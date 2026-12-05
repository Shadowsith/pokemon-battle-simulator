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

/**
 * Critical hits, Gen 7/8 rules (as in @pkmn/sim gen 8): crit ratio 1 → 1/24,
 * 2 → 1/8, 3 → 1/2, 4+ → always; high-crit moves carry ratio 2; Focus Energy /
 * Scope Lens / Razor Claw add one stage; a crit deals ×1.5 and ignores the
 * attacker's negative offensive and the defender's positive defensive stage.
 * Hand-computed level-100 reference values below (Charizard 6 vs Blastoise 9).
 */
describe('DamageCalcService critical hits (Gen 8)', () => {
  const calc = new DamageCalcService();
  const charizard = (patch: Partial<BattlePokemon> = {}) => mon(6, patch);
  const blastoise = (patch: Partial<BattlePokemon> = {}) => mon(9, patch);
  const fixed = (v: number) => () => v;

  it('reads the move\'s crit ratio from the dex (normal 1, high-crit 2, always-crit moves flagged)', () => {
    expect(calc.baseCritRatio(move('tackle'))).toBe(1);
    expect(calc.baseCritRatio(move('slash'))).toBe(2);
    expect(calc.baseCritRatio(move('stoneedge'))).toBe(2);
    expect(calc.willCrit(move('stormthrow'))).toBeTrue(); // always crits in Gen 6-8
    expect(calc.willCrit(move('tackle'))).toBeFalse();
  });

  it('rollCrit uses the Gen 7/8 chances per stage: 1/24, 1/8, 1/2, always', () => {
    // stage 0 (ratio 1): 1/24
    expect(calc.rollCrit(move('tackle'), 0, fixed(0.04))).toBeTrue(); // 0.04*24 < 1
    expect(calc.rollCrit(move('tackle'), 0, fixed(0.05))).toBeFalse(); // 0.05*24 >= 1
    // stage 1 (ratio 2): 1/8 - a high-crit move or one bonus stage
    expect(calc.rollCrit(move('tackle'), 1, fixed(0.12))).toBeTrue();
    expect(calc.rollCrit(move('tackle'), 1, fixed(0.13))).toBeFalse();
    expect(calc.rollCrit(move('slash'), 0, fixed(0.12))).toBeTrue();
    // stage 2 (ratio 3): 1/2 - e.g. Focus Energy's +2 on a normal move
    expect(calc.rollCrit(move('slash'), 1, fixed(0.49))).toBeTrue();
    expect(calc.rollCrit(move('slash'), 1, fixed(0.5))).toBeFalse();
    expect(calc.rollCrit(move('tackle'), 2, fixed(0.49))).toBeTrue();
    expect(calc.rollCrit(move('tackle'), 2, fixed(0.5))).toBeFalse();
    // stage 3+ (ratio 4): always, even with rng() = 0.999
    expect(calc.rollCrit(move('tackle'), 3, fixed(0.999))).toBeTrue();
    expect(calc.critRatio(move('tackle'), 99)).toBe(4); // clamped
  });

  it('always-crit moves crit without spending an RNG value', () => {
    const throwing = () => {
      throw new Error('no rng call expected');
    };
    expect(calc.rollCrit(move('stormthrow'), 0, throwing)).toBeTrue();
  });

  it('a crit deals 1.5× damage (60 → 90 for Flamethrower Charizard → Blastoise)', () => {
    const flamethrower = move('flamethrower');
    const normal = calc.calculateDamage(charizard(), blastoise(), flamethrower, {}, 1);
    const crit = calc.calculateDamage(charizard(), blastoise(), flamethrower, { crit: true }, 1);
    expect(normal).toBe(60);
    expect(crit).toBe(90);
  });

  it('a crit ignores the attacker\'s negative and the defender\'s positive stage', () => {
    const dragonClaw = move('dragonclaw'); // 80 BP physical, neutral here
    const lowAtk = charizard({ boosts: { ...freshBoosts(), atk: -6 } });
    const highDef = blastoise({ boosts: { ...freshBoosts(), def: 6 } });
    expect(calc.calculateDamage(lowAtk, blastoise(), dragonClaw, {}, 1)).toBe(16);
    expect(calc.calculateDamage(lowAtk, blastoise(), dragonClaw, { crit: true }, 1)).toBe(90); // -6 ignored
    expect(calc.calculateDamage(charizard(), highDef, dragonClaw, {}, 1)).toBe(16);
    expect(calc.calculateDamage(charizard(), highDef, dragonClaw, { crit: true }, 1)).toBe(90); // +6 ignored
    // ...but negative defensive / positive offensive stages still apply on a crit
    const highAtk = charizard({ boosts: { ...freshBoosts(), atk: 6 } });
    const lowDef = blastoise({ boosts: { ...freshBoosts(), def: -6 } });
    expect(calc.calculateDamage(highAtk, blastoise(), dragonClaw, { crit: true }, 1)).toBe(351); // ×4 atk ×1.5
    expect(calc.calculateDamage(charizard(), lowDef, dragonClaw, { crit: true }, 1)).toBe(351); // ×4 def ×1.5
  });

  it('burn still halves a physical crit', () => {
    const dragonClaw = move('dragonclaw');
    const burned = charizard({ status: { ...freshStatus(), major: 'brn' } });
    expect(calc.calculateDamage(burned, blastoise(), dragonClaw, {}, 1)).toBe(30);
    expect(calc.calculateDamage(burned, blastoise(), dragonClaw, { crit: true }, 1)).toBe(45);
  });
});
