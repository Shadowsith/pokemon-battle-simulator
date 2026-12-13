import { MOVE_LIBRARY, Move } from '../models/move.model';
import { BattlePokemon, freshBoosts, freshStatus } from '../models/pokemon.model';
import { ScriptedRng } from '../battle/engine/testing/scripted-rng';
import { StatusService } from './status.service';

const move = (id: string): Move => MOVE_LIBRARY.find((m) => m.showdownId === id)!;

function mon(dexId: number, patch: Partial<BattlePokemon> = {}): BattlePokemon {
  return {
    dexId,
    name: `#${dexId}`,
    maxHp: 320,
    currentHp: 320,
    types: [],
    status: freshStatus(),
    boosts: freshBoosts(),
    ...patch,
  };
}

/**
 * Gen 8 secondary-effect rolls of {@link StatusService}. The @pkmn dex serves
 * a single secondary in BOTH `secondary` and `secondaries` (Body Slam,
 * Thunderbolt, Scald), so the secondary list must be deduplicated - a 30 %
 * chance rolled twice would land ~51 % of the time and draw one rng value
 * too many (the same rule StatChangeService.resolve uses).
 */
describe('StatusService secondary effects (single roll per secondary)', () => {
  const status = new StatusService();

  it('Body Slam draws exactly one secondary roll for its 30 % par chance (fail)', () => {
    const rng = new ScriptedRng([0.99]); // 99 >= 30: the par roll fails
    const inflicted = status.rollInfliction(move('bodyslam'), mon(6), 100, rng.rng);
    expect(inflicted).toBeNull();
    expect(rng.calls).toBe(1); // exactly one secondary roll, not two
    expect(() => rng.assertExhausted()).not.toThrow();
  });

  it('Body Slam draws exactly one secondary roll for its 30 % par chance (success)', () => {
    const rng = new ScriptedRng([0.1]); // 10 < 30: par lands
    const inflicted = status.rollInfliction(move('bodyslam'), mon(6), 100, rng.rng);
    expect(inflicted).toBe('par');
    expect(rng.calls).toBe(1);
    expect(() => rng.assertExhausted()).not.toThrow();
  });

  it('Thunderbolt and Scald also roll their status secondary exactly once', () => {
    for (const id of ['thunderbolt', 'scald']) {
      const rng = new ScriptedRng([0.99]);
      expect(status.rollInfliction(move(id), mon(3), 100, rng.rng)).toBeNull();
      expect(rng.calls).toBe(1);
    }
  });

  it('a move without a status secondary draws no secondary roll', () => {
    const rng = new ScriptedRng([]);
    expect(status.rollInfliction(move('tackle'), mon(6), 100, rng.rng)).toBeNull();
    expect(rng.calls).toBe(0);
  });

  it('flinchChance reads a single flinch secondary (Iron Head 30 %, Tackle 0 %)', () => {
    expect(status.flinchChance(move('ironhead'))).toBe(30);
    expect(status.flinchChance(move('bodyslam'))).toBe(0);
    expect(status.flinchChance(move('tackle'))).toBe(0);
  });
});
