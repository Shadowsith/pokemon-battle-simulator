import { Battle, Dex } from '@pkmn/sim';
import { DamageCalcService } from '../../services/damage-calc.service';
import { MOVE_LIBRARY, Move } from '../../models/move.model';
import { BattlePokemon, StatKey, freshBoosts, freshStatus } from '../../models/pokemon.model';
import { abilityDefenseMods, abilityMoveType, abilityOffenseMods } from '../ability-effects';
import type { WeatherKind } from '../weather';
import type { TerrainKind } from '../field-effects';

/**
 * Ability damage against the reference (@pkmn/sim, Gen 8), all 16 rolls per
 * case - the same forced-roll pipeline as damage-calc.reference.spec.ts:
 * a `gen8customgame` battle with Team Preview repealed, level 100, 31 IVs /
 * 0 EVs, `battle.randomizer` forced to roll r and the sim's own
 * `battle.actions.getDamage`. Here the sets carry real abilities, and the
 * move runs through the sim's ModifyType / ModifyMove events first (that is
 * where Pixilate changes the type and Sheer Force drops the secondaries)
 * and its TryPrimaryHit event (Aura Break), with the active attacker and
 * target set (Unaware reads them).
 * Our side builds its damage modifiers exactly like the move resolver
 * (abilityOffenseMods / abilityDefenseMods / abilityMoveType, Unaware,
 * Scrappy, Adaptability's STAB). Expected values come from the reference only.
 */

interface MonSpec {
  species: string;
  dexId: number;
  ability: string;
  hpFraction?: number;
  status?: 'brn' | 'psn';
  boosts?: Partial<Record<StatKey, number>>;
}

interface Case {
  move: string;
  attacker: MonSpec;
  defender: MonSpec;
  crit?: boolean;
  weather?: WeatherKind;
  terrain?: TerrainKind;
}

const calc = new DamageCalcService();
const moveOf = (id: string): Move => MOVE_LIBRARY.find((m) => m.showdownId === id)!;

function ours(c: Case): number[] {
  const move = moveOf(c.move);
  const mk = (spec: MonSpec): BattlePokemon => {
    const hp = calc.hpStat(spec.dexId);
    return {
      dexId: spec.dexId,
      name: spec.species,
      maxHp: hp,
      currentHp: Math.floor(hp * (spec.hpFraction ?? 1)),
      types: [],
      status: { ...freshStatus(), major: spec.status ?? null },
      boosts: { ...freshBoosts(), ...spec.boosts },
      ability: spec.ability,
    };
  };
  const attacker = mk(c.attacker);
  const defender = mk(c.defender);
  const dexType = Dex.forGen(8).moves.get(c.move).type;
  const changed = abilityMoveType(attacker, move, dexType);
  const moveType = changed ?? dexType;
  const scrappy = attacker.ability === 'scrappy';
  const eff = calc.effectiveness(move, defender, moveType, false, scrappy);
  const abilities = [attacker.ability, defender.ability];
  const ctx = {
    moveType,
    weather: c.weather ?? null,
    terrain: c.terrain ?? null,
    crit: !!c.crit,
    auras: { fairy: abilities.includes('fairyaura'), dark: abilities.includes('darkaura'), broken: abilities.includes('aurabreak') },
  };
  const am = abilityOffenseMods(attacker, move, eff, { ...ctx, typeChanged: !!changed });
  const adm = abilityDefenseMods(defender, move, eff, ctx);
  const rolls: number[] = [];
  for (let n = 0; n < 16; n++) {
    rolls.push(
      adm.immune
        ? 0
        : calc.calculateDamage(attacker, defender, move, {
            moveType,
            powerMult: am.powerMult * adm.powerMult,
            atkStatMult: am.atkStatMult * adm.atkStatMult,
            defStatMult: adm.defStatMult,
            finalMult: am.finalMult * adm.finalMult,
            stab: am.stab,
            crit: c.crit,
            weather: c.weather ?? null,
            ignoreAtkStage: defender.ability === 'unaware',
            ignoreDefStage: attacker.ability === 'unaware',
            scrappy,
          }, (85 + n) / 100),
    );
  }
  return rolls;
}

function reference(c: Case): number[] {
  const dex = Dex.forGen(8);
  const format = dex.formats.get('gen8customgame@@@!Team Preview', true);
  const battle = new Battle({ format, formatid: format.id });
  const setOf = (s: MonSpec, moveId: string) => ({
    name: s.species,
    species: s.species,
    item: '',
    ability: s.ability,
    moves: [moveId],
    nature: 'Serious',
    gender: 'M',
    level: 100,
    ivs: { hp: 31, atk: 31, def: 31, spa: 31, spd: 31, spe: 31 },
    evs: { hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 },
  });
  battle.setPlayer('p1', { name: 'P1', team: [setOf(c.attacker, c.move)] });
  battle.setPlayer('p2', { name: 'P2', team: [setOf(c.defender, 'splash')] });
  const source = battle.p1.active[0]!;
  const target = battle.p2.active[0]!;
  for (const [mon, spec] of [[source, c.attacker], [target, c.defender]] as const) {
    if (spec.hpFraction !== undefined) mon.sethp(Math.floor(mon.maxhp * spec.hpFraction));
    if (spec.status) mon.setStatus(spec.status, mon);
    if (spec.boosts) Object.assign(mon.boosts, spec.boosts);
  }
  if (c.weather === 'sun') battle.field.setWeather('sunnyday', source);
  if (c.weather === 'rain') battle.field.setWeather('raindance', source);
  if (c.weather === 'sand') battle.field.setWeather('sandstorm', source);
  if (c.terrain) battle.field.setTerrain(c.terrain, source);
  const move = dex.getActiveMove(c.move);
  battle.runEvent('ModifyType', source, target, move, move);
  battle.runEvent('ModifyMove', source, target, move, move);
  move.willCrit = !!c.crit;
  // The real hit flow's context: Unaware reads the active attacker / target,
  // Aura Break arms the move in TryPrimaryHit.
  battle.activePokemon = source;
  battle.activeTarget = target;
  battle.runEvent('TryPrimaryHit', target, source, move);
  const rolls: number[] = [];
  for (let r = 0; r < 16; r++) {
    battle.randomizer = (base) => battle.trunc(battle.trunc(base * (100 - r)) / 100);
    const damage = battle.actions.getDamage(source, target, move, true);
    rolls.push(typeof damage === 'number' ? damage : 0);
  }
  return rolls.reverse();
}

const MEW = { species: 'Mew', dexId: 151, ability: 'synchronize' };

describe('ability damage vs @pkmn/sim Gen 8 (all 16 rolls)', () => {
  const cases: [string, Case][] = [
    ['Adaptability doubles STAB (Porygon-Z Tri Attack)', { move: 'triattack', attacker: { species: 'Porygon-Z', dexId: 474, ability: 'adaptability' }, defender: MEW }],
    ['Sheer Force boosts a move with secondaries (Nidoking Earth Power)', { move: 'earthpower', attacker: { species: 'Nidoking', dexId: 34, ability: 'sheerforce' }, defender: MEW }],
    ['Sheer Force leaves a move without secondaries alone (Nidoking Earthquake)', { move: 'earthquake', attacker: { species: 'Nidoking', dexId: 34, ability: 'sheerforce' }, defender: MEW }],
    ['Reckless boosts recoil moves (Staraptor Brave Bird)', { move: 'bravebird', attacker: { species: 'Staraptor', dexId: 398, ability: 'reckless' }, defender: MEW }],
    ['Sand Force boosts Rock moves in sand (Excadrill Rock Slide)', { move: 'rockslide', attacker: { species: 'Excadrill', dexId: 530, ability: 'sandforce' }, defender: MEW, weather: 'sand' }],
    ['Solar Power raises Sp. Atk in sun (Charizard Flamethrower)', { move: 'flamethrower', attacker: { species: 'Charizard', dexId: 6, ability: 'solarpower' }, defender: MEW, weather: 'sun' }],
    ['Hustle raises Attack (Togepi Tackle)', { move: 'tackle', attacker: { species: 'Togepi', dexId: 175, ability: 'hustle' }, defender: MEW }],
    ['Pixilate turns Normal moves Fairy with ×1.2 (Sylveon Hyper Voice)', { move: 'hypervoice', attacker: { species: 'Sylveon', dexId: 700, ability: 'pixilate' }, defender: { species: 'Garchomp', dexId: 445, ability: 'roughskin' } }],
    ['Refrigerate turns Normal moves Ice (Amaura Body Slam)', { move: 'bodyslam', attacker: { species: 'Amaura', dexId: 698, ability: 'refrigerate' }, defender: { species: 'Garchomp', dexId: 445, ability: 'roughskin' } }],
    ['Normalize turns every move Normal with ×1.2 (Delcatty Thunderbolt)', { move: 'thunderbolt', attacker: { species: 'Delcatty', dexId: 301, ability: 'normalize' }, defender: MEW }],
    ['Toxic Boost while poisoned (Zangoose Crush Claw)', { move: 'crushclaw', attacker: { species: 'Zangoose', dexId: 335, ability: 'toxicboost', status: 'psn' }, defender: MEW }],
    ['Flare Boost while burned (Drifblim Shadow Ball)', { move: 'shadowball', attacker: { species: 'Drifblim', dexId: 426, ability: 'flareboost', status: 'brn' }, defender: { species: 'Gengar', dexId: 94, ability: 'levitate' } }],
    ['Defeatist at half HP (Archeops Rock Slide)', { move: 'rockslide', attacker: { species: 'Archeops', dexId: 567, ability: 'defeatist', hpFraction: 0.5 }, defender: MEW }],
    ['Sniper on a critical hit (Kingdra Surf)', { move: 'surf', attacker: { species: 'Kingdra', dexId: 230, ability: 'sniper' }, defender: MEW, crit: true }],
    ['Scrappy hits a Ghost with Normal moves (Kangaskhan Body Slam on Gengar)', { move: 'bodyslam', attacker: { species: 'Kangaskhan', dexId: 115, ability: 'scrappy' }, defender: { species: 'Gengar', dexId: 94, ability: 'levitate' } }],
    ['Fairy Aura on the attacker (Xerneas Moonblast)', { move: 'moonblast', attacker: { species: 'Xerneas', dexId: 716, ability: 'fairyaura' }, defender: MEW }],
    ['Dark Aura against Aura Break (Yveltal Dark Pulse on Zygarde)', { move: 'darkpulse', attacker: { species: 'Yveltal', dexId: 717, ability: 'darkaura' }, defender: { species: 'Zygarde', dexId: 718, ability: 'aurabreak' } }],
    ['Unaware attacker ignores the defender\'s Defense boosts (Quagsire Earthquake)', { move: 'earthquake', attacker: { species: 'Quagsire', dexId: 195, ability: 'unaware' }, defender: { ...MEW, boosts: { def: 4 } } }],
    ['Unaware defender ignores the attacker\'s Attack boosts (Clefable vs +2 Garchomp)', { move: 'earthquake', attacker: { species: 'Garchomp', dexId: 445, ability: 'roughskin', boosts: { atk: 2 } }, defender: { species: 'Clefable', dexId: 36, ability: 'unaware' } }],
    ['Heatproof halves the attacker\'s Fire power (Bronzong vs Flamethrower)', { move: 'flamethrower', attacker: { species: 'Charizard', dexId: 6, ability: 'blaze' }, defender: { species: 'Bronzong', dexId: 437, ability: 'heatproof' } }],
    ['Dry Skin takes Fire ×1.25 (Toxicroak vs Flamethrower)', { move: 'flamethrower', attacker: { species: 'Charizard', dexId: 6, ability: 'blaze' }, defender: { species: 'Toxicroak', dexId: 454, ability: 'dryskin' } }],
    ['Grass Pelt raises Defense in Grassy Terrain (Gogoat vs Tackle)', { move: 'tackle', attacker: MEW, defender: { species: 'Gogoat', dexId: 673, ability: 'grasspelt' }, terrain: 'grassyterrain' }],
    ['Marvel Scale raises Defense with a status (Milotic vs Tackle)', { move: 'tackle', attacker: MEW, defender: { species: 'Milotic', dexId: 350, ability: 'marvelscale', status: 'brn' } }],
    ['Wonder Guard stops a neutral hit (Shedinja vs Tackle)', { move: 'shadowball', attacker: MEW, defender: { species: 'Shedinja', dexId: 292, ability: 'wonderguard' } }],
    ['Wonder Guard lets a super-effective hit through (Shedinja vs Flamethrower)', { move: 'flamethrower', attacker: MEW, defender: { species: 'Shedinja', dexId: 292, ability: 'wonderguard' } }],
    ['Iron Fist boosts punches (Hitmonchan Thunder Punch)', { move: 'thunderpunch', attacker: { species: 'Hitmonchan', dexId: 107, ability: 'ironfist' }, defender: MEW }],
  ];
  for (const [name, c] of cases) {
    it(name, () => {
      expect(ours(c)).toEqual(reference(c));
    });
  }
});
