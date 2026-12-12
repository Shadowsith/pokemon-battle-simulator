import { MOVE_LIBRARY, Move } from '../models/move.model';
import { freshBoosts, freshStatus } from '../models/pokemon.model';
import { StatChangeService } from './stat-change.service';
import { ScriptedRng } from '../battle/engine/testing';

/**
 * The secondary-roll contract of {@link StatChangeService.resolve}: exactly
 * one rng draw per secondary the service actually applies (@pkmn/sim rolls
 * each secondary once), and no draw for the secondaries it does not apply -
 * status-only (Body Slam's paralysis) and flinch-only (Iron Head) secondaries
 * roll in StatusService / the flinch path instead, so a hit spends one
 * secondary draw in total.
 */

const moves = (...ids: string[]): Move[] => ids.map((id) => MOVE_LIBRARY.find((m) => m.showdownId === id)!);
const mon = { dexId: 6, name: 'Test', maxHp: 100, currentHp: 100, types: ['fire'], status: freshStatus(), boosts: freshBoosts() };

const service = new StatChangeService();

/** resolve on a damaging hit with the given rng values; fails loudly on an unscripted draw. */
const resolveWith = (move: Move, rng: number[]) =>
  service.resolve(move, mon.types, 50, new ScriptedRng(rng).rng);

describe('StatChangeService secondaries (Gen 8, one roll per secondary like @pkmn/sim)', () => {
  it('a status-only secondary (Body Slam\'s 30% paralysis) draws no rng value here', () => {
    const rng = new ScriptedRng([]); // any draw would throw
    const res = service.resolve(moves('bodyslam')[0], mon.types, 50, rng.rng);
    expect(res.toUser).toEqual({});
    expect(res.toTarget).toEqual({});
    rng.assertExhausted();
  });

  it('a flinch-only secondary (Iron Head) draws no rng value here', () => {
    const rng = new ScriptedRng([]);
    const res = service.resolve(moves('ironhead')[0], mon.types, 50, rng.rng);
    expect(res.toTarget).toEqual({});
    rng.assertExhausted();
  });

  it('a burn-only secondary (Fire Blast\'s 10%) draws no rng value here', () => {
    const rng = new ScriptedRng([]);
    const res = service.resolve(moves('fireblast')[0], mon.types, 50, rng.rng);
    expect(res.toTarget).toEqual({});
    rng.assertExhausted();
  });

  it('a boost secondary rolls exactly once and applies its drop on a hit (Icy Wind: -1 Speed)', () => {
    const rng = new ScriptedRng([0.0]); // 0 < 100: the secondary applies
    const res = service.resolve(moves('icywind')[0], mon.types, 50, rng.rng);
    expect(res.toTarget).toEqual({ spe: -1 });
    rng.assertExhausted();

    const missed = new ScriptedRng([0.999]); // chance 100: still one roll, always applies
    expect(service.resolve(moves('icywind')[0], mon.types, 50, missed.rng).toTarget).toEqual({ spe: -1 });
    missed.assertExhausted();
  });

  it('a chance-based self boost rolls exactly once (Ancient Power: 10% for +1 all)', () => {
    const hit = new ScriptedRng([0.05]); // 5 < 10: the boost applies
    const res = service.resolve(moves('ancientpower')[0], mon.types, 50, hit.rng);
    expect(res.toUser['atk']).toBe(1);
    hit.assertExhausted();

    const missed = new ScriptedRng([0.5]); // 50 >= 10: no boost, but the roll was spent
    const res2 = service.resolve(moves('ancientpower')[0], mon.types, 50, missed.rng);
    expect(res2.toUser).toEqual({});
    missed.assertExhausted();
  });

  it('no secondary draws anything without a damaging hit', () => {
    const rng = new ScriptedRng([]);
    expect(service.resolve(moves('bodyslam')[0], mon.types, 0, rng.rng)).toEqual({ toUser: {}, toTarget: {} });
    expect(service.resolve(moves('icywind')[0], mon.types, 0, rng.rng)).toEqual({ toUser: {}, toTarget: {} });
    rng.assertExhausted();
  });
});
