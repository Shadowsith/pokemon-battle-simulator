import { MOVE_LIBRARY, Move } from '../../../models/move.model';
import { DamageCalcService } from '../../../services/damage-calc.service';
import { FieldView, Slot } from '../../battle-format';
import { CommandRequest, STRUGGLE_MOVE, isValidCommand } from '../controller';
import { NpcController } from '../npc-controller';
import { ScenarioBuilder } from './scenario-builder';

const tackle: Move = MOVE_LIBRARY.find((m) => m.showdownId === 'tackle')!;

const P0: Slot = { side: 'player', pos: 0 };
const O0: Slot = { side: 'opponent', pos: 0 };
const singlesField: FieldView = { format: 'singles', alive: () => true };

/**
 * Struggle (Gen 4+): a PP-tracked Pokémon with no usable move (all PP 0, or
 * locked into a 0-PP move) is offered only Struggle; no controller may commit
 * a 0-PP move. Struggle costs no PP, ignores the Choice lock and recoils ¼ of
 * the user's max HP (handled by DamageCalcService's `struggleRecoil`).
 */
describe('Struggle when no move is usable', () => {
  it('offers only Struggle in the request and never drives PP below 0', async () => {
    const scenario = new ScenarioBuilder()
      .seed('struggle-request')
      .player({ mons: [{ dexId: 6, moves: ['tackle'], item: 'choiceband' }] })
      .opponent({ mons: [{ dexId: 3, moves: ['tackle'] }] })
      .build();
    // Spend the whole moveset's PP before the battle starts.
    scenario.state.movePp.set({ '0:tackle': 0 });

    const outcome = await scenario.run();

    // Turn 1's request offers exactly Struggle, unlocked, PP-untracked.
    const req = scenario.sides.player.requests[0][0];
    expect(req.moves.map((o) => o.move.showdownId)).toEqual(['struggle']);
    expect(req.moves[0].locked).toBeNull();
    expect(req.moves[0].pp).toBeNull();

    // Struggle was committed every turn: PP stayed at 0 (never -1), the recoil
    // line was logged, and the Choice lock was never set by Struggle.
    expect(scenario.state.movePp()['0:tackle']).toBe(0);
    expect(
      scenario.logKeys.some((k) => k === 'battle.log.recoil' || k === 'battle.log.recoilCrash'),
    ).toBeTrue();
    expect(scenario.state.choiceLocks()).toEqual({});
    expect(outcome).not.toBeNull();
  });

  it('isValidCommand accepts Struggle (with or without a target) and rejects a 0-PP move', () => {
    const struggleReq: CommandRequest = {
      slot: P0,
      moves: [{ move: STRUGGLE_MOVE, pp: null, locked: null }],
      switches: [],
      items: [],
    };
    expect(isValidCommand(struggleReq, { kind: 'move', move: STRUGGLE_MOVE, target: null }, singlesField)).toBeTrue();
    expect(isValidCommand(struggleReq, { kind: 'move', move: STRUGGLE_MOVE, target: O0 }, singlesField)).toBeTrue();

    const ppReq: CommandRequest = {
      slot: P0,
      moves: [{ move: tackle, pp: 0, locked: null }],
      switches: [],
      items: [],
    };
    expect(isValidCommand(ppReq, { kind: 'move', move: tackle, target: null }, singlesField)).toBeFalse();
  });

  it('NpcController picks Struggle when every offered move is 0-PP or locked', () => {
    const scenario = new ScenarioBuilder()
      .seed('struggle-npc')
      .player({ mons: [{ dexId: 6, moves: ['tackle'] }] })
      .opponent({ mons: [{ dexId: 3, moves: ['tackle'] }] })
      .build();
    const npc = new NpcController(scenario.state, new DamageCalcService(), 'player', async () => {}, false);
    const req: CommandRequest = {
      slot: P0,
      moves: [
        { move: tackle, pp: 0, locked: null },
        { move: tackle, pp: 3, locked: 'battle.lock.encore' },
      ],
      switches: [],
      items: [],
    };
    const cmd = npc.chooseMove(req);
    expect(cmd.kind).toBe('move');
    if (cmd.kind === 'move') expect(cmd.move.showdownId).toBe('struggle');
  });
});
