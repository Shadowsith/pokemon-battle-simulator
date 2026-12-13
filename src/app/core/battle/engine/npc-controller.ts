import { Side, Slot, livingAlly, livingFoes, livingSlots, otherSide, positions, slotKey } from '../battle-format';
import { Command, CommandRequest, STRUGGLE_MOVE, SideController, usableMoves } from './controller';
import { chooseNpcMove, pickSwitchIn } from '../npc-ai';
import { chooseNpcBagItem } from '../npc-bag';
import { DamageCalcService } from '../../services/damage-calc.service';
import { BattleState } from './battle-state';

/**
 * The NPC trainer driving one side: bag items from the bag scorer when they
 * make sense, else moves from the battle AI; replacements and Baton Pass
 * takers by best matchup against the other side.
 */
export class NpcController implements SideController {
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
    for (const req of requests) cmds[req.slot.pos] = this.chooseMove(req);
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
    const s = this.state;
    const slot = req.slot;
    if (this.allowItems) {
      const item = this.chooseItem(req);
      if (item) return item;
    }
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

  /** The offered reserve with the best matchup against the foes on the field. */
  private bestMatchup(options: number[]): number {
    const s = this.state;
    const team = s.teamOf(this.side);
    const foeSide = otherSide(this.side);
    const foes = livingSlots(foeSide, s.field()).map((x) => s.monAt(x)!);
    const fallbackFoe = s.teamOf(foeSide)[s.activeOf(foeSide)[0]] ?? s.teamOf(foeSide)[0];
    const excluded = new Set(team.map((_, i) => i).filter((i) => !options.includes(i)));
    const best = pickSwitchIn(
      this.calc,
      team,
      team.map((_, i) => s.movesFor(this.side, i)),
      foes.length ? foes : [fallbackFoe],
      excluded,
    );
    return best >= 0 ? best : options[0];
  }
}
