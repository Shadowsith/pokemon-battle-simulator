import { Side, Slot, livingAlly, livingFoes, livingSlots, otherSide, positions, slotKey } from '../battle-format';
import { Command, CommandRequest, STRUGGLE_MOVE, SideController, usableMoves } from './controller';
import { chooseNpcMove } from '../npc-ai';
import { chooseNpcBagItem } from '../npc-bag';
import { MatchupEstimator, MatchupMon } from '../npc-matchup';
import { NpcSwitchAdvisor, SwitchCandidate } from '../npc-switch';
import { DamageCalcService } from '../../services/damage-calc.service';
import { BattleState } from './battle-state';

/**
 * The NPC trainer driving one side: bag items from the bag scorer when they
 * make sense, a voluntary switch when the active Pokémon loses its matchup
 * clearly and a reserve wins it ({@link NpcSwitchAdvisor}), else moves from
 * the battle AI; replacements, Baton Pass and pivot takers by best duel
 * against the other side. The simulator drives both sides with this class.
 */
export class NpcController implements SideController {
  private readonly advisor = new NpcSwitchAdvisor();
  /** Turn number of each position's last voluntary switch (slot key → turn). */
  private readonly lastSwitch = new Map<string, number>();

  constructor(
    private readonly state: BattleState,
    private readonly calc: DamageCalcService,
    private readonly side: Side,
    /** Pacing pause before a send-in, so the trainer seems to pick. */
    private readonly pause: (ms: number) => Promise<void>,
    /** Whether this controller may spend bag items (the fallback AI never does). */
    private readonly allowItems: boolean = true,
  ) {}

  async chooseCommands(requests: CommandRequest[]): Promise<(Command | null)[]> {
    const cmds: (Command | null)[] = [];
    // Two positions must not switch to the same reserve.
    const taken = new Set<number>();
    for (const req of requests) {
      // A bag item the scorer wants (a heal in danger …) goes first, then a
      // voluntary switch, else the best move.
      const item = this.allowItems ? this.chooseItem(req) : null;
      if (item) {
        cmds[req.slot.pos] = item;
        continue;
      }
      const sw = this.chooseSwitch(req, taken);
      if (sw !== null) taken.add(sw);
      cmds[req.slot.pos] = sw !== null ? { kind: 'switch', to: sw } : this.attack(req);
    }
    return cmds;
  }

  async chooseReplacement(_slot: Slot, options: number[]): Promise<number> {
    await this.pause(600);
    return this.bestMatchup(options);
  }

  async chooseBatonTaker(_slot: Slot, options: number[]): Promise<number> {
    return this.bestMatchup(options);
  }

  async choosePivotTaker(_slot: Slot, options: number[]): Promise<number> {
    return this.bestMatchup(options);
  }

  /** The AI's action for the request's slot: a bag item when sensible, else a move (Struggle when nothing is usable). */
  chooseMove(req: CommandRequest): Command {
    if (this.allowItems) {
      const item = this.chooseItem(req);
      if (item) return item;
    }
    return this.attack(req);
  }

  /** The battle AI's move for the request's slot (Struggle when nothing is usable). */
  private attack(req: CommandRequest): Command {
    const s = this.state;
    const slot = req.slot;
    const ally = livingAlly(slot, s.field());
    const usable = usableMoves(req).map((o) => o.move);
    const choice = chooseNpcMove({
      calc: this.calc,
      field: s.field(),
      slot,
      user: s.monAt(slot)!,
      // Never commit a 0-PP or locked move: with nothing usable, the only
      // legal action is Struggle (the request offers it in that case).
      moves: usable.length ? usable : [STRUGGLE_MOVE],
      monAt: (x) => s.monAt(x),
      allyMoves: ally ? s.movesFor(this.side, s.partyIdxAt(ally)) : [],
      protectStreak: s.protectStreak[s.streakKey(slot)] ?? 0,
      hasSubstitute: s.substituteOf(slot) > 0,
      foreseen: new Set(Object.keys(s.futureAttacks)),
      foeReserves: s.bench(otherSide(this.side)).length,
      ownReserves: s.bench(this.side, slot.pos).length,
      foeTaunted: new Set(
        positions(s.format())
          .filter((p) => s.tauntOf({ side: otherSide(this.side), pos: p }) > 0)
          .map((p) => slotKey({ side: otherSide(this.side), pos: p })),
      ),
      foeSeeded: new Set(
        positions(s.format())
          .filter((p) => s.seededBy({ side: otherSide(this.side), pos: p }))
          .map((p) => slotKey({ side: otherSide(this.side), pos: p })),
      ),
      foeTrapped: new Set(
        positions(s.format())
          .filter((p) => s.isTrapped({ side: otherSide(this.side), pos: p }))
          .map((p) => slotKey({ side: otherSide(this.side), pos: p })),
      ),
      rng: s.rng,
    });
    return { kind: 'move', move: choice.move, target: choice.target };
  }

  /**
   * The bag scorer's pick for the request's slot, or null to attack. PP items
   * are never offered here: the NPC side doesn't track PP.
   */
  private chooseItem(req: CommandRequest): Command | null {
    const s = this.state;
    const slot = req.slot;
    const idx = s.partyIdxAt(slot);
    const bag = s.bagOf(this.side, slot.pos);
    if (!bag || bag.isEmpty) return null;
    if (s.maxItemUses > 0 && s.itemUses[this.side].length >= s.maxItemUses) return null;
    const foes = livingFoes(slot, s.field()).map((f) => ({
      mon: s.monAt(f)!,
      moves: s.movesFor(otherSide(this.side), s.partyIdxAt(f)),
    }));
    const choice = chooseNpcBagItem({
      bag,
      userIdx: idx,
      user: s.monAt(slot)!,
      team: s.teamOf(this.side),
      movesOf: (i) => s.movesFor(this.side, i),
      ppOf: (i, moveId) => {
        if (!s.ppSides[this.side]) return null;
        const move = s.movesFor(this.side, i).find((m) => m.showdownId === moveId);
        return s.movePp()[s.ppKey(this.side, i, moveId)] ?? (move ? this.calc.maxPp(move) : null);
      },
      maxPp: (m) => this.calc.maxPp(m),
      foes,
      calc: this.calc,
      rng: s.rng,
      turn: s.turnCount,
      uses: s.itemUses[this.side],
      maxUses: s.maxItemUses,
    });
    if (!choice) return null;
    return { kind: 'item', itemId: choice.itemId, target: choice.target, moveId: choice.moveId };
  }

  /** The reserve this position switches to voluntarily this turn, or null to stay and act. */
  private chooseSwitch(req: CommandRequest, taken: ReadonlySet<number>): number | null {
    const s = this.state;
    const slot = req.slot;
    const user = s.monAt(slot);
    if (!user || !req.switches.length) return null;
    const usable = usableMoves(req).map((o) => o.move);
    const candidates = this.candidates(req.switches.filter((i) => !taken.has(i)));
    const key = slotKey(slot);
    const last = this.lastSwitch.get(key);
    const verdict = this.advisor.decide({
      estimator: this.estimator(),
      user: { mon: user, side: this.side, moves: usable.length ? usable : [STRUGGLE_MOVE] },
      foes: this.foesOnField(),
      candidates,
      turnsSinceSwitch: last === undefined ? Infinity : s.turnCount - last,
      hasSubstitute: s.substituteOf(slot) > 0,
      rng: s.rng,
    });
    if (verdict.to === null) return null;
    this.lastSwitch.set(key, s.turnCount);
    return verdict.to;
  }

  /** The offered reserve with the best duel against the foes on the field. */
  private bestMatchup(options: number[]): number {
    const best = this.advisor.bestReplacement(this.estimator(), this.candidates(options), this.foesOnField());
    return best >= 0 ? best : options[0];
  }

  private estimator(): MatchupEstimator {
    return new MatchupEstimator(this.calc, { field: this.state.field(), weather: this.state.weather()?.kind ?? null });
  }

  /** The living foes on the field with their movesets. */
  private foesOnField(): MatchupMon[] {
    const s = this.state;
    const foeSide = otherSide(this.side);
    return livingSlots(foeSide, s.field()).map((x) => ({
      mon: s.monAt(x)!,
      side: foeSide,
      moves: s.movesFor(foeSide, s.partyIdxAt(x)),
    }));
  }

  private candidates(options: readonly number[]): SwitchCandidate[] {
    const s = this.state;
    const team = s.teamOf(this.side);
    return options
      .filter((i) => (team[i]?.currentHp ?? 0) > 0)
      .map((i) => ({ idx: i, mon: team[i], side: this.side, moves: s.movesFor(this.side, i) }));
  }
}
