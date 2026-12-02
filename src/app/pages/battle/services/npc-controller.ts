import { Side, Slot, livingAlly, livingSlots, otherSide } from '../../../core/battle/battle-format';
import { Command, CommandRequest, SideController, usableMoves } from '../../../core/battle/engine/controller';
import { chooseNpcMove, pickSwitchIn } from '../../../core/battle/npc-ai';
import { DamageCalcService } from '../../../core/services/damage-calc.service';
import { BattleStateService } from './battle-state.service';

/**
 * The NPC trainer driving one side: moves from the battle AI, replacements
 * and Baton Pass takers by best matchup against the other side.
 */
export class NpcController implements SideController {
  constructor(
    private readonly state: BattleStateService,
    private readonly calc: DamageCalcService,
    private readonly side: Side,
    /** Pacing pause before a send-in, so the trainer seems to pick. */
    private readonly pause: (ms: number) => Promise<void>,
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

  /** The AI's move for the request's slot (any move when everything is locked). */
  chooseMove(req: CommandRequest): Command {
    const s = this.state;
    const slot = req.slot;
    const ally = livingAlly(slot, s.field());
    const usable = usableMoves(req).map((o) => o.move);
    const choice = chooseNpcMove({
      calc: this.calc,
      field: s.field(),
      slot,
      user: s.monAt(slot)!,
      moves: usable.length ? usable : req.moves.map((o) => o.move),
      monAt: (x) => s.monAt(x),
      allyMoves: ally ? s.movesFor(this.side, s.partyIdxAt(ally)) : [],
      protectStreak: s.protectStreak[s.streakKey(slot)] ?? 0,
      hasSubstitute: s.substituteOf(slot) > 0,
      foreseen: new Set(Object.keys(s.futureAttacks)),
      foeReserves: s.bench(otherSide(this.side)).length,
      ownReserves: s.bench(this.side).length,
      rng: s.rng,
    });
    return { kind: 'move', move: choice.move, target: choice.target };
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
