import { Battle, Dex } from '@pkmn/sim';
import { DamageCalcService, DamageMods } from './damage-calc.service';
import { MOVE_LIBRARY, Move } from '../models/move.model';
import { BattlePokemon, StatKey, freshBoosts, freshStatus } from '../models/pokemon.model';
import { NatureId } from '../models/nature.model';
import { defenseMods, offenseMods } from '../battle/item-effects';
import { abilityDefenseMods } from '../battle/ability-effects';
import { TerrainKind, terrainPowerMult } from '../battle/field-effects';

/**
 * L1 damage comparison against the reference implementation (@pkmn/sim, Gen 8):
 * docs/battle-logic-check.md §3 L1 / §3 "L4" and the W2-C task of
 * .omc/plans/battle-logic-open-items.md. Expected values come from the
 * reference only, never from our own engine output.
 *
 * How the reference's 16 rolls are read (the sim's battle API is driven
 * directly, with every roll forced):
 *
 *  - a `@pkmn/sim` Gen 8 battle in the `gen8customgame` format with the
 *    `!Team Preview` rule repealed (`Dex.forGen(8).formats.get(..., true)`),
 *    so the battle starts straight into the move request with the leads
 *    active; doubles cases use `gen8doublescustomgame`;
 *  - every Pokémon is level 100 with 31 IVs / 0 EVs (the sim's set defaults)
 *    and the ability `No Ability`, so the reference's stats equal
 *    DamageCalcService's level-100 stat line (verified: Charizard hp 297,
 *    atk 204, def 192, spa 254, spd 206, spe 236; Adamant atk 224 / spa 228);
 *  - `battle.randomizer` is the exact function the sim's real damage flow
 *    calls (`tr(tr(baseDamage * (100 - random(16))) / 100)`); it is replaced
 *    with the roll forced to r = 0..15, then `battle.actions.getDamage` (the
 *    sim's own damage calculation) returns the exact damage for that roll
 *    (`false` on a type immunity → recorded as 0);
 *  - reference roll r means (100 - r)%, our damage roll n means (85 + n)%,
 *    so n = 15 - r: the reference array is reversed before comparing;
 *  - single-use effects are armed the way the real hit flow arms them: the
 *    gem boost is the `gem` volatile the flow adds before the hit, and a
 *    resist berry eats itself inside the sim's damage event, so both are
 *    (re-)applied before every roll.
 *  - the weather cases set the battle's weather before the rolls
 *    (`battle.field.setWeather`), the same field the sim's
 *    WeatherModifyDamage handlers read.
 *
 * This forced-roll pipeline was validated against a real @pkmn/sim battle
 * turn: a Life Orb Charizard's resisted Flamethrower with the damage roll
 * drawn as r=3 dealt 74 HP, identical to the value this pipeline predicts
 * for r=3 (see .omc/plans/briefs/REPORT-W2-C.md).
 *
 * Every case asserts all 16 rolls exactly, computed live against @pkmn/sim.
 * The wave-2 round (F2-A) rewrote DamageCalcService.calculateDamage to the
 * sim's own Gen 5+ rounding chain (integer base damage truncated at every
 * step, spread / weather / crit / roll on the integer base, then STAB /
 * effectiveness / burn / final item modifiers as chained 4096-based
 * fractions) - the 19 deviations documented in REPORT-W2-C.md became exact
 * matches and were flipped from pending() to live assertions here, plus the
 * three weather cases.
 */

/** A side's attacker / defender for one comparison case. */
interface MonSpec {
  species: string;
  dexId: number;
  nature?: NatureId;
  item?: string;
  /** The defender's ability (Thick Fat); default `No Ability`, like the sim harness sets everyone. */
  ability?: string;
  burned?: boolean;
  boosts?: Partial<Record<StatKey, number>>;
}

interface ReferenceCase {
  move: string;
  attacker: MonSpec;
  defender: MonSpec;
  /** Doubles: the move hits both foes (spread modifier ×0.75). */
  spread?: boolean;
  /** The partner used Helping Hand on the attacker this turn (×1.5 power). */
  helpingHand?: boolean;
  crit?: boolean;
  /** The weather the field carries (sun / rain / sand). */
  weather?: 'sun' | 'rain' | 'sand';
  /** The terrain the field carries (Gen 8: Electric / Grassy / Misty). */
  terrain?: TerrainKind;
}

const calc = new DamageCalcService();
const moveOf = (id: string): Move => MOVE_LIBRARY.find((m) => m.showdownId === id)!;

/** A battle-ready mon for our engine, mirroring the reference case. */
function mon(spec: MonSpec): BattlePokemon {
  return {
    dexId: spec.dexId,
    name: spec.species,
    maxHp: 100,
    currentHp: 100,
    types: [],
    status: spec.burned ? { ...freshStatus(), major: 'brn' } : freshStatus(),
    boosts: { ...freshBoosts(), ...spec.boosts },
    item: spec.item ?? null,
    nature: spec.nature,
    ability: spec.ability as BattlePokemon['ability'],
  };
}

/**
 * Our 16 rolls for a case, through the same path the resolver uses: the
 * item multipliers from `offenseMods` / `defenseMods` become `DamageMods`,
 * and the random factor is our damage roll n = 0..15 (85%..100%).
 */
function ourRolls(c: ReferenceCase): number[] {
  const move = moveOf(c.move);
  const attacker = mon(c.attacker);
  const defender = mon(c.defender);
  const eff = calc.effectiveness(move, defender);
  const om = offenseMods(attacker, move, eff);
  const dm = defenseMods(defender, move, eff);
  const adm = abilityDefenseMods(defender, move, eff);
  const mods: DamageMods = {
    spread: c.spread,
    helpingHand: c.helpingHand,
    powerMult: om.powerMult * terrainPowerMult(c.terrain ?? null, move, attacker, defender),
    atkStatMult: om.atkStatMult * adm.atkStatMult,
    defStatMult: dm.defStatMult,
    finalMult: om.finalMult * dm.finalMult,
    crit: c.crit,
    weather: c.weather ?? null,
  };
  const rolls: number[] = [];
  for (let n = 0; n < 16; n++) {
    rolls.push(calc.calculateDamage(attacker, defender, move, mods, (85 + n) / 100));
  }
  return rolls;
}

/** @pkmn/sim Gen 8's 16 rolls for the same case, ordered by our roll index n. */
function referenceRolls(c: ReferenceCase): number[] {
  const dex = Dex.forGen(8);
  const doubles = !!c.spread || !!c.helpingHand;
  const formatId = `${doubles ? 'gen8doublescustomgame' : 'gen8customgame'}@@@!Team Preview`;
  const format = dex.formats.get(formatId, true);
  const battle = new Battle({ format, formatid: format.id });
  const setOf = (s: MonSpec, moveId: string) => ({
    name: s.species,
    species: s.species,
    item: s.item ?? '',
    ability: s.ability ?? 'No Ability',
    moves: [moveId],
    nature: s.nature ?? 'Serious',
    gender: 'M',
    level: 100,
    // 31 IVs / 0 EVs on every stat, the sim's set defaults made explicit.
    ivs: { hp: 31, atk: 31, def: 31, spa: 31, spd: 31, spe: 31 },
    evs: { hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 },
  });
  const filler: MonSpec = { species: 'Mew', dexId: 151 };
  const p1 = [setOf(c.attacker, c.move)];
  const p2 = [setOf(c.defender, 'tackle')];
  if (doubles) {
    p1.push(setOf(filler, 'helpinghand'));
    p2.push(setOf(filler, 'tackle'));
  }
  battle.setPlayer('p1', { name: 'P1', team: p1 });
  battle.setPlayer('p2', { name: 'P2', team: p2 });
  const source = battle.p1.active[0]!;
  const target = battle.p2.active[0]!;
  if (c.attacker.burned) source.setStatus('brn', source);
  if (c.attacker.boosts) Object.assign(source.boosts, c.attacker.boosts);
  if (c.defender.boosts) Object.assign(target.boosts, c.defender.boosts);
  if (c.helpingHand) source.addVolatile('helpinghand');
  if (c.weather === 'sun') battle.field.setWeather('sunnyday', source);
  if (c.weather === 'rain') battle.field.setWeather('raindance', source);
  if (c.weather === 'sand') battle.field.setWeather('sandstorm', source);
  if (c.terrain) battle.field.setTerrain(c.terrain, source);
  const move = dex.getActiveMove(c.move);
  move.willCrit = !!c.crit;
  if (c.spread) move.spreadHit = true;
  const rolls: number[] = [];
  for (let r = 0; r < 16; r++) {
    // Single-use effects: arm them per roll like the real hit flow does.
    if (c.attacker.item?.endsWith('gem')) source.addVolatile('gem');
    if (c.defender.item?.endsWith('berry')) target.setItem(c.defender.item, target);
    battle.randomizer = (base) => battle.trunc(battle.trunc(base * (100 - r)) / 100);
    const damage = battle.actions.getDamage(source, target, move, true);
    rolls.push(typeof damage === 'number' ? damage : 0);
  }
  return rolls.reverse();
}

const CHARIZARD = { species: 'Charizard', dexId: 6 };
const BLASTOISE = { species: 'Blastoise', dexId: 9 };

describe('DamageCalcService vs @pkmn/sim Gen 8 (L1 damage reference)', () => {
  const assertMatches = (name: string, c: ReferenceCase) =>
    it(name, () => {
      expect(ourRolls(c)).toEqual(referenceRolls(c));
    });

  // 51,51,52,52,53,54,54,55,55,56,57,57,58,58,59,60
  assertMatches('physical neutral hit without STAB matches all 16 rolls (Charizard Dragon Claw → Blastoise)', {
    move: 'dragonclaw',
    attacker: CHARIZARD,
    defender: BLASTOISE,
  });

  // 85,86,87,88,89,90,91,92,93,94,95,96,97,98,99,100
  assertMatches('special neutral hit without STAB matches all 16 rolls (Alakazam Ice Beam → Mew)', {
    move: 'icebeam',
    attacker: { species: 'Alakazam', dexId: 65 },
    defender: { species: 'Mew', dexId: 151 },
  });

  // 85,86,87,88,89,90,91,92,93,94,95,96,97,98,99,100
  assertMatches('special neutral hit of another type matches all 16 rolls (Alakazam Flamethrower → Mew)', {
    move: 'flamethrower',
    attacker: { species: 'Alakazam', dexId: 65 },
    defender: { species: 'Mew', dexId: 151 },
  });

  // 0 on every roll
  assertMatches('type immunity (×0) deals no damage on every roll (Charizard Earthquake → Skarmory)', {
    move: 'earthquake',
    attacker: CHARIZARD,
    defender: { species: 'Skarmory', dexId: 227 },
  });

  // 0 on every roll
  assertMatches('type immunity (×0) deals no damage on every roll (Alakazam Thunderbolt → Garchomp)', {
    move: 'thunderbolt',
    attacker: { species: 'Alakazam', dexId: 65 },
    defender: { species: 'Garchomp', dexId: 445 },
  });

  // The 19 cases below deviated in the wave-2 survey (REPORT-W2-C.md: our old
  // float product vs the reference's integer truncation chain, 1-5 HP apart).
  // F2-A rewrote calculateDamage to the sim's chain, so they now assert all
  // 16 rolls live, together with three weather cases. Reference roll tables
  // (85%..100%) are in the comment above each case.

  // 105,106,108,109,109,111,112,114,115,117,117,118,120,121,123,124
  assertMatches('STAB on a neutral hit matches all 16 rolls (Charizard Flamethrower → Mew)', {
    move: 'flamethrower',
    attacker: CHARIZARD,
    defender: { species: 'Mew', dexId: 151 },
  });

  // 210,212,216,218,218,222,224,228,230,234,234,236,240,242,246,248
  assertMatches('super-effective ×2 matches all 16 rolls (Charizard Flamethrower → Venusaur)', {
    move: 'flamethrower',
    attacker: CHARIZARD,
    defender: { species: 'Venusaur', dexId: 3 },
  });

  // 384,392,396,400,404,408,412,416,424,428,432,436,440,444,448,456
  assertMatches('super-effective ×4 matches all 16 rolls (Alakazam Ice Beam → Garchomp)', {
    move: 'icebeam',
    attacker: { species: 'Alakazam', dexId: 65 },
    defender: { species: 'Garchomp', dexId: 445 },
  });

  // 51,51,51,52,53,54,54,54,55,56,57,57,57,58,59,60
  assertMatches('resisted ×½ matches all 16 rolls (Charizard Flamethrower → Blastoise)', {
    move: 'flamethrower',
    attacker: CHARIZARD,
    defender: BLASTOISE,
  });

  // 22,22,22,22,23,23,23,24,24,24,24,25,25,25,25,26
  assertMatches('resisted ×¼ matches all 16 rolls (Blastoise Surf → Kingdra)', {
    move: 'surf',
    attacker: BLASTOISE,
    defender: { species: 'Kingdra', dexId: 230 },
  });

  // 50,50,51,51,52,53,53,54,54,55,56,56,57,57,58,59
  assertMatches('burn halves a physical hit with pokeRound on all 16 rolls (burned Snorlax Body Slam → Blastoise)', {
    move: 'bodyslam',
    attacker: { species: 'Snorlax', dexId: 143, burned: true },
    defender: BLASTOISE,
  });

  // 75,76,77,78,79,80,80,81,82,83,84,85,86,87,88,89
  assertMatches('Choice Band pokes the boosted stat into the base on all 16 rolls (Charizard Dragon Claw → Blastoise)', {
    move: 'dragonclaw',
    attacker: { species: 'Charizard', dexId: 6, item: 'choiceband' },
    defender: BLASTOISE,
  });

  // 75,76,77,78,78,80,81,81,82,83,84,85,86,87,87,89
  assertMatches('Choice Specs pokes the boosted stat into the base on all 16 rolls (Charizard Flamethrower → Blastoise)', {
    move: 'flamethrower',
    attacker: { species: 'Charizard', dexId: 6, item: 'choicespecs' },
    defender: BLASTOISE,
  });

  // 66,66,66,68,69,70,70,70,71,73,74,74,74,75,77,78
  assertMatches('Life Orb 5324/4096 matches all 16 rolls (Charizard Flamethrower → Blastoise)', {
    move: 'flamethrower',
    attacker: { species: 'Charizard', dexId: 6, item: 'lifeorb' },
    defender: BLASTOISE,
  });

  // 252,254,259,262,262,266,269,274,276,281,281,283,288,290,295,298
  assertMatches('Expert Belt 4915/4096 on a super-effective hit matches all 16 rolls (Charizard Flamethrower → Venusaur)', {
    move: 'flamethrower',
    attacker: { species: 'Charizard', dexId: 6, item: 'expertbelt' },
    defender: { species: 'Venusaur', dexId: 3 },
  });

  // 105,106,108,109,109,111,112,114,115,117,117,118,120,121,123,124
  assertMatches('a resist berry halves with pokeRound on all 16 rolls (Charizard Flamethrower → Venusaur holding Occa Berry)', {
    move: 'flamethrower',
    attacker: CHARIZARD,
    defender: { species: 'Venusaur', dexId: 3, item: 'occaberry' },
  });

  // 65,66,66,67,68,69,69,70,71,72,72,73,74,75,75,77
  assertMatches('a gem boosts base power by 5325/4096 on all 16 rolls (Charizard holding Fire Gem, Flamethrower → Blastoise)', {
    move: 'flamethrower',
    attacker: { species: 'Charizard', dexId: 6, item: 'firegem' },
    defender: BLASTOISE,
  });

  // 39,40,40,41,42,42,42,42,43,44,44,45,45,45,46,47
  assertMatches('spread ×0.75 in doubles matches all 16 rolls (Charizard Heat Wave → Blastoise)', {
    move: 'heatwave',
    attacker: CHARIZARD,
    defender: BLASTOISE,
    spread: true,
  });

  // 75,76,77,78,78,80,81,81,82,83,84,85,86,87,87,89
  assertMatches('Helping Hand ×1.5 into base power matches all 16 rolls (Charizard Flamethrower → Blastoise, partner helped)', {
    move: 'flamethrower',
    attacker: CHARIZARD,
    defender: BLASTOISE,
    helpingHand: true,
  });

  // 76,77,78,79,80,81,81,82,83,84,85,86,87,88,89,90
  assertMatches('a critical hit truncates ×1.5 before the roll on all 16 rolls (Charizard Dragon Claw → Blastoise)', {
    move: 'dragonclaw',
    attacker: CHARIZARD,
    defender: BLASTOISE,
    crit: true,
  });

  // 76,77,78,79,80,81,81,82,83,84,85,86,87,88,89,90
  assertMatches("a crit ignores the attacker's negative and the defender's positive stage on all 16 rolls (atk −6 / def +6)", {
    move: 'dragonclaw',
    attacker: { species: 'Charizard', dexId: 6, boosts: { atk: -6 } },
    defender: { species: 'Blastoise', dexId: 9, boosts: { def: 6 } },
    crit: true,
  });

  // 55,55,56,57,57,58,59,59,60,61,61,62,63,63,64,65
  assertMatches('nature Adamant matches all 16 rolls (Charizard Dragon Claw → Blastoise)', {
    move: 'dragonclaw',
    attacker: { species: 'Charizard', dexId: 6, nature: 'adamant' },
    defender: BLASTOISE,
  });

  // 54,55,56,57,57,58,59,60,60,60,61,62,63,63,64,65
  assertMatches('nature Modest matches all 16 rolls (Charizard Flamethrower → Blastoise)', {
    move: 'flamethrower',
    attacker: { species: 'Charizard', dexId: 6, nature: 'modest' },
    defender: BLASTOISE,
  });

  // 46,46,47,48,48,48,49,50,50,51,51,52,52,53,54,54
  assertMatches('nature Calm on the defender matches all 16 rolls (Charizard Flamethrower → Blastoise)', {
    move: 'flamethrower',
    attacker: CHARIZARD,
    defender: { species: 'Blastoise', dexId: 9, nature: 'calm' },
  });

  // The weather modifier pokes into the integer base before the crit and the
  // roll, exactly where @pkmn/sim runs its WeatherModifyDamage event.

  assertMatches('sun boosts Fire ×1.5 into the base on all 16 rolls (Charizard Flamethrower → Mew)', {
    move: 'flamethrower',
    attacker: CHARIZARD,
    defender: { species: 'Mew', dexId: 151 },
    weather: 'sun',
  });

  assertMatches('rain weakens Fire ×0.5 into the base on all 16 rolls (Charizard Flamethrower → Mew)', {
    move: 'flamethrower',
    attacker: CHARIZARD,
    defender: { species: 'Mew', dexId: 151 },
    weather: 'rain',
  });

  assertMatches("sandstorm's Rock SpD ×1.5 matches all 16 rolls (Blastoise Surf → Golem)", {
    move: 'surf',
    attacker: BLASTOISE,
    defender: { species: 'Golem', dexId: 76 },
    weather: 'sand',
  });

  // Wave 3 (W3-A): the defender's Thick Fat halves the ATTACKER's stat
  // (@pkmn/sim's onSourceModifyAtk / onSourceModifySpA, chainModify(0.5)) -
  // our engine feeds it as atkStatMult 2048/4096 into the same chain.
  assertMatches('Thick Fat halves the attacker\'s stat on all 16 rolls (Charizard Flamethrower → Mamoswine)', {
    move: 'flamethrower',
    attacker: CHARIZARD,
    defender: { species: 'Mamoswine', dexId: 473, ability: 'thickfat' },
  });

  // The terrain modifiers are base-power changes (@pkmn/sim's onBasePower,
  // priority 6): Electric / Grassy boost a grounded attacker's own-type moves
  // by chainModify([5325, 4096]), Grassy halves Earthquake against a grounded
  // defender and Misty halves Dragon moves against one - all exact 4096
  // fractions consumed by the same chain.

  assertMatches('Electric Terrain boosts a grounded attacker on all 16 rolls (Alakazam Thunderbolt → Mew)', {
    move: 'thunderbolt',
    attacker: { species: 'Alakazam', dexId: 65 },
    defender: { species: 'Mew', dexId: 151 },
    terrain: 'electricterrain',
  });

  assertMatches('Grassy Terrain boosts a grounded Grass attacker on all 16 rolls (Roserade Leaf Storm → Mew)', {
    move: 'leafstorm',
    attacker: { species: 'Roserade', dexId: 407 },
    defender: { species: 'Mew', dexId: 151 },
    terrain: 'grassyterrain',
  });

  assertMatches('Grassy Terrain halves Earthquake against a grounded defender on all 16 rolls (Charizard Earthquake → Garchomp)', {
    move: 'earthquake',
    attacker: CHARIZARD,
    defender: { species: 'Garchomp', dexId: 445 },
    terrain: 'grassyterrain',
  });

  assertMatches('Misty Terrain halves Dragon moves against a grounded defender on all 16 rolls (Charizard Dragon Claw → Blastoise)', {
    move: 'dragonclaw',
    attacker: CHARIZARD,
    defender: BLASTOISE,
    terrain: 'mistyterrain',
  });
});
