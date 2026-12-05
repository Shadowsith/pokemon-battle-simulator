import { DamageCalcService } from './damage-calc.service';
import { MOVE_LIBRARY, Move } from '../models/move.model';
import { BattlePokemon, freshBoosts, freshStatus } from '../models/pokemon.model';

const move = (id: string): Move => MOVE_LIBRARY.find((m) => m.showdownId === id)!;

function mon(dexId: number, patch: Partial<BattlePokemon> = {}): BattlePokemon {
  return {
    dexId,
    name: `#${dexId}`,
    maxHp: 300,
    currentHp: 300,
    types: [],
    status: freshStatus(),
    boosts: freshBoosts(),
    ...patch
  };
}

/**
 * Nature handling in the damage / speed formulas. Hand-computed level-100
 * reference stats (Gen 6 base stats, 31 IVs, 0 EVs): Charizard (6) atk 204,
 * spa 254, spe 236, hp 297; Blastoise (9) def 236, spd 246.
 */
describe('DamageCalcService natures', () => {
  const calc = new DamageCalcService();
  const charizard = (patch: Partial<BattlePokemon> = {}) => mon(6, patch);
  const blastoise = (patch: Partial<BattlePokemon> = {}) => mon(9, patch);

  it('missing or neutral nature gives the classic numbers (regression)', () => {
    const flamethrower = move('flamethrower'); // 90 BP special, STAB, ×0.5 vs Water
    const dmg = (m: BattlePokemon) => calc.calculateDamage(m, blastoise(), flamethrower, {}, 1);
    expect(dmg(charizard())).toBe(60); // hand-computed level-100 value
    expect(dmg(charizard({ nature: undefined }))).toBe(60);
    expect(dmg(charizard({ nature: 'serious' }))).toBe(60);
    expect(dmg(charizard({ nature: 'hardy' }))).toBe(60);
  });

  it('Adamant raises a physical hit and lowers a special one', () => {
    const dragonClaw = move('dragonclaw'); // 80 BP physical, no STAB here
    const flamethrower = move('flamethrower');
    const physical = (m: BattlePokemon) => calc.calculateDamage(m, blastoise(), dragonClaw, {}, 1);
    const special = (m: BattlePokemon) => calc.calculateDamage(m, blastoise(), flamethrower, {}, 1);
    expect(physical(charizard({ nature: 'adamant' }))).toBe(65); // atk 204 → 224
    expect(physical(charizard())).toBe(60);
    expect(special(charizard({ nature: 'adamant' }))).toBe(54); // spa 254 → 228
    expect(special(charizard({ nature: 'modest' }))).toBe(65); // spa 254 → 279
  });

  it('the defender’s nature applies to its defence stat', () => {
    const flamethrower = move('flamethrower');
    const dmg = (d: BattlePokemon) => calc.calculateDamage(charizard(), d, flamethrower, {}, 1);
    expect(dmg(blastoise())).toBe(60);
    expect(dmg(blastoise({ nature: 'calm' }))).toBeLessThan(60); // spd 246 → 270
    expect(dmg(blastoise({ nature: 'rash' }))).toBeGreaterThan(60); // spd 246 → 221
  });

  it('Timid vs Brave flips the turn order of equal-Speed Pokémon', () => {
    const timid = charizard({ nature: 'timid' });
    const brave = charizard({ nature: 'brave' });
    const neutral = charizard();
    expect(calc.effectiveSpeed(timid)).toBe(259); // spe 236 → 259
    expect(calc.effectiveSpeed(brave)).toBe(212); // spe 236 → 212
    expect(calc.effectiveSpeed(timid)).toBeGreaterThan(calc.effectiveSpeed(brave));
    expect(calc.effectiveSpeed(neutral)).toBe(calc.effectiveSpeed(charizard({ nature: 'serious' })));
    expect(calc.effectiveSpeed(charizard({ nature: undefined }))).toBe(236);
  });

  it('statLine applies the nature to the five battle stats but never to HP', () => {
    const neutral = calc.statLine(6)!;
    const adamant = calc.statLine(6, 'adamant')!;
    expect(neutral).toEqual({ hp: 297, atk: 204, def: 192, spa: 254, spd: 206, spe: 236 });
    expect(adamant.atk).toBe(224);
    expect(adamant.spa).toBe(228);
    expect(adamant.spe).toBe(236);
    expect(adamant.hp).toBe(neutral.hp);
    expect(calc.statLine(6, undefined)).toEqual(neutral);
  });
});
