import { MOVE_LIBRARY, Move } from '../models/move.model';
import { BattlePokemon, freshBoosts, freshStatus } from '../models/pokemon.model';
import { DamageCalcService, damageRoll } from '../services/damage-calc.service';
import { StatChangeService } from '../services/stat-change.service';
import { StatusService } from '../services/status.service';
import { Slot } from './battle-format';
import { BattleEngine } from './engine/battle-engine';
import { BattleState } from './engine/battle-state';
import { Command, CommandRequest, SideController, usableMoves } from './engine/controller';
import { NpcController } from './engine/npc-controller';
import { HeadlessPresenter } from './engine/presenter';
import {
  abilityDefenseMods,
  abilityOffenseMods,
  abilityResidual,
  abilitySpeedMult,
  entryAbility,
} from './ability-effects';

const moves = (...ids: string[]): Move[] => ids.map((id) => MOVE_LIBRARY.find((m) => m.showdownId === id)!);

function mon(dexId: number, types: string[], hp = 300, ability?: string): BattlePokemon {
  return {
    dexId,
    name: `#${dexId}`,
    maxHp: hp,
    currentHp: hp,
    types,
    status: freshStatus(),
    boosts: freshBoosts(),
    ability,
  };
}

const P0: Slot = { side: 'player', pos: 0 };
const O0: Slot = { side: 'opponent', pos: 0 };

const logKeys = (l: unknown): string[] =>
  l == null
    ? []
    : Array.isArray((l as { join?: unknown[] }).join)
      ? (l as { join: unknown[] }).join.flatMap(logKeys)
      : [(l as { key: string }).key];

/** An rng that hands out the given values in order (the last one repeats). */
const seq = (...vals: number[]) => {
  let i = 0;
  return () => vals[Math.min(i++, vals.length - 1)];
};

describe('ability-effects (pure)', () => {
  it('entryAbility: weather setters and Intimidate', () => {
    expect(entryAbility(mon(59, ['fire'], 300, 'drizzle'))).toEqual({ weather: 'rain' });
    expect(entryAbility(mon(59, ['fire'], 300, 'drought'))).toEqual({ weather: 'sun' });
    expect(entryAbility(mon(59, ['ground'], 300, 'sandstream'))).toEqual({ weather: 'sand' });
    expect(entryAbility(mon(59, ['ice'], 300, 'snowwarning'))).toEqual({ weather: 'hail' });
    expect(entryAbility(mon(59, ['normal'], 300, 'intimidate'))).toEqual({
      statDrop: { stat: 'atk', delta: -1 },
    });
    expect(entryAbility(mon(59, ['fire'], 300, 'blaze'))).toBeNull();
    expect(entryAbility(mon(59, ['fire'], 300))).toBeNull();
  });

  it('abilityOffenseMods: pinch abilities boost the attacking stat, only below ⅓ HP and only of their type', () => {
    const blaze = mon(6, ['fire'], 300, 'blaze');
    const fire = moves('flamethrower')[0];
    const water = moves('surf')[0];
    blaze.currentHp = 100; // exactly ⅓
    // @pkmn/sim applies the pinch abilities to the attacking STAT (ModifyAtk /
    // ModifySpA chainModify(1.5)), not to the base power.
    expect(abilityOffenseMods(blaze, fire, 2).atkStatMult).toBe(1.5);
    expect(abilityOffenseMods(blaze, fire, 2).powerMult).toBe(1);
    expect(abilityOffenseMods(blaze, water, 1).atkStatMult).toBe(1);
    blaze.currentHp = 101; // above ⅓
    expect(abilityOffenseMods(blaze, fire, 2).atkStatMult).toBe(1);
    // Huge Power doubles the Attack stat only (@pkmn/sim onModifyAtk): physical moves.
    expect(abilityOffenseMods(mon(6, ['fire'], 300, 'hugepower'), moves('tackle')[0], 1).atkStatMult).toBe(2);
    expect(abilityOffenseMods(mon(6, ['fire'], 300, 'hugepower'), fire, 1).atkStatMult).toBe(1);
    const burned = mon(6, ['fire'], 300, 'guts');
    burned.status.major = 'brn';
    expect(abilityOffenseMods(burned, moves('tackle')[0], 1).atkStatMult).toBe(1.5);
    expect(abilityOffenseMods(mon(6, ['fire'], 300, 'guts'), moves('tackle')[0], 1).atkStatMult).toBe(1);
    expect(abilityOffenseMods(mon(6, ['fire'], 300, 'technician'), moves('tackle')[0], 1).powerMult).toBe(1.5);
    expect(abilityOffenseMods(mon(6, ['fire'], 300, 'technician'), fire, 1).powerMult).toBe(1); // 90 BP
  });

  it('abilityDefenseMods: immunities, absorbs and defensive multipliers', () => {
    const eq = moves('earthquake')[0];
    const lev = mon(6, ['fire'], 300, 'levitate');
    expect(abilityDefenseMods(lev, eq, 2)).toEqual(jasmine.objectContaining({
      defStatMult: 1,
      atkStatMult: 1,
      powerMult: 1,
      finalMult: 1,
      immune: true,
      absorb: false,
    }));
    const volt = mon(25, ['electric'], 300, 'voltabsorb');
    const bolt = moves('thunderbolt')[0];
    const v = abilityDefenseMods(volt, bolt, 1);
    expect(v.immune).toBeTrue();
    expect(v.absorb).toBeTrue();
    // type-based immunity is not duplicated by the ability
    expect(abilityDefenseMods(mon(6, ['fire'], 300, 'blaze'), eq, 2).immune).toBeFalse();
    // Thick Fat halves the ATTACKER's Attack / Sp.Atk on Fire / Ice moves
    // (@pkmn/sim's onSourceModifyAtk / onSourceModifySpA), not the defender's stat.
    const thick = mon(6, ['fire'], 300, 'thickfat');
    expect(abilityDefenseMods(thick, moves('flamethrower')[0], 2).atkStatMult).toBe(0.5);
    expect(abilityDefenseMods(thick, moves('icebeam')[0], 2).atkStatMult).toBe(0.5);
    expect(abilityDefenseMods(thick, moves('flamethrower')[0], 2).defStatMult).toBe(1);
    expect(abilityDefenseMods(thick, moves('surf')[0], 1).atkStatMult).toBe(1);
    const multi = mon(6, ['fire'], 300, 'multiscale');
    expect(abilityDefenseMods(multi, moves('tackle')[0], 2).finalMult).toBe(0.5);
    multi.currentHp = 299;
    expect(abilityDefenseMods(multi, moves('tackle')[0], 2).finalMult).toBe(1);
    const rock = mon(6, ['fire'], 300, 'solidrock');
    expect(abilityDefenseMods(rock, moves('tackle')[0], 2).finalMult).toBe(0.75);
    expect(abilityDefenseMods(rock, moves('tackle')[0], 0.5).finalMult).toBe(1);
  });

  it('abilitySpeedMult: weather abilities ×2, Quick Feet ×1.5 with a status', () => {
    const chloro = mon(6, ['grass'], 300, 'chlorophyll');
    expect(abilitySpeedMult(chloro, 'sun')).toBe(2);
    expect(abilitySpeedMult(chloro, null)).toBe(1);
    expect(abilitySpeedMult(mon(6, ['water'], 300, 'swiftswim'), 'rain')).toBe(2);
    expect(abilitySpeedMult(mon(6, ['ground'], 300, 'sandrush'), 'sand')).toBe(2);
    expect(abilitySpeedMult(mon(6, ['ice'], 300, 'slushrush'), 'hail')).toBe(2);
    const quick = mon(6, ['normal'], 300, 'quickfeet');
    expect(abilitySpeedMult(quick, null)).toBe(1);
    quick.status.major = 'brn';
    expect(abilitySpeedMult(quick, null)).toBe(1.5);
    // Paralysis: Quick Feet also cancels the paralysis halving (×1.5 net).
    quick.status.major = 'par';
    expect(abilitySpeedMult(quick, null)).toBe(3);
  });

  it('abilityResidual: Rain Dish / Ice Body heal in their weather, Dry Skin heals in rain and hurts in sun', () => {
    const rain = mon(6, ['water'], 300, 'raindish');
    rain.currentHp = 200;
    expect(abilityResidual(rain, 'rain')).toEqual({ delta: 18, kind: 'heal' });
    expect(abilityResidual(rain, 'sun')).toBeNull();
    const dry = mon(6, ['grass'], 300, 'dryskin');
    dry.currentHp = 200;
    expect(abilityResidual(dry, 'rain')).toEqual({ delta: 37, kind: 'heal' });
    // Gen 8 (@pkmn/sim onWeather): Dry Skin loses ⅛ in sun, like Solar Power.
    expect(abilityResidual(dry, 'sun')).toEqual({ delta: -37, kind: 'hurt' });
    expect(abilityResidual(mon(6, ['fire'], 300, 'solarpower'), 'sun')).toEqual({ delta: -37, kind: 'hurt' });
    const ice = mon(6, ['ice'], 300, 'icebody');
    ice.currentHp = 200;
    expect(abilityResidual(ice, 'hail')).toEqual({ delta: 18, kind: 'heal' });
  });
});

/** The headless engine with scripted sides, for the entry / hit ability tests. */
describe('BattleEngine abilities (headless)', () => {
  const calc = new DamageCalcService();
  let state: BattleState;
  let presenter: HeadlessPresenter;
  let engine: BattleEngine;

  class ScriptedPlayer implements SideController {
    constructor(private readonly script: ((req: CommandRequest) => Command)[] = []) {}
    async chooseCommands(reqs: CommandRequest[]): Promise<(Command | null)[]> {
      const turn = this.script.shift();
      return reqs.map((r) =>
        turn ? turn(r) : { kind: 'move', move: usableMoves(r)[0].move, target: null },
      );
    }
    async chooseReplacement(_s: Slot, o: number[]): Promise<number> {
      return o[0];
    }
    async chooseBatonTaker(_s: Slot, o: number[]): Promise<number> {
      return o[0];
    }
    async choosePivotTaker(_s: Slot, o: number[]): Promise<number> {
      return o[0];
    }
  }

  function setup(playerMon: BattlePokemon, oppMon: BattlePokemon, seed = 'abilities'): void {
    state = new BattleState(calc);
    presenter = new HeadlessPresenter();
    const ai = (side: 'player' | 'opponent') => new NpcController(state, calc, side, async () => {});
    const player = new ScriptedPlayer();
    const controllers = {
      player: {
        chooseCommands: (r: CommandRequest[]) => player.chooseCommands(r),
        chooseReplacement: (s: Slot, o: number[]) => player.chooseReplacement(s, o),
        chooseBatonTaker: (s: Slot, o: number[]) => player.chooseBatonTaker(s, o),
        choosePivotTaker: (s: Slot, o: number[]) => player.choosePivotTaker(s, o),
      },
      opponent: ai('opponent'),
    };
    engine = new BattleEngine(state, presenter, controllers, calc, new StatusService(), new StatChangeService());
    state.format.set('singles');
    state.playerTeam.set([playerMon]);
    state.opponentTeam.set([oppMon]);
    state.playerMovesets.set([moves('flamethrower', 'tackle')]);
    state.opponentMovesets.set([moves('vinewhip', 'sludgebomb')]);
    state.activePlayer.set([0]);
    state.activeOpponent.set([0]);
    state.reseed(seed);
  }

  it('Intimidate lowers the foe\'s Attack when the ability holder is sent in', async () => {
    setup(mon(6, ['fire', 'flying']), mon(59, ['normal'], 300, 'intimidate'));
    state.phase.set('fight');
    await engine.sendIn(O0, 0);
    expect(state.playerTeam()[0].boosts.atk).toBe(-1);
    expect(state.opponentTeam()[0].abilityRevealed).toBeTrue();
    expect(logKeys(state.log())).toContain('battle.log.ability.statDrop');
  });

  it('Drizzle sets rain on entry (and only when the weather differs)', async () => {
    setup(mon(6, ['fire', 'flying']), mon(7, ['water'], 300, 'drizzle'));
    state.phase.set('fight');
    await engine.sendIn(O0, 0);
    expect(state.weather()?.kind).toBe('rain');
    expect(state.weather()?.turns).toBe(5);
    expect(logKeys(state.log())).toContain('battle.log.ability.weather');
    expect(state.opponentTeam()[0].abilityRevealed).toBeTrue();
  });

  it('Levitate makes Ground moves fail without damage', async () => {
    setup(mon(6, ['fire', 'flying']), mon(25, ['electric'], 300, 'levitate'));
    state.phase.set('fight');
    state.rng = seq(0.99); // every roll high: the hit would connect without the immunity
    await engine.resolver.performMove(moves('earthquake')[0], P0, O0);
    expect(state.opponentTeam()[0].currentHp).toBe(300);
    expect(logKeys(state.log())).toContain('battle.log.ability.immune');
    expect(state.opponentTeam()[0].abilityRevealed).toBeTrue();
  });

  it('Volt Absorb absorbs an Electric hit and heals ¼ max HP', async () => {
    const foe = mon(25, ['electric'], 300, 'voltabsorb');
    foe.currentHp = 200;
    setup(mon(6, ['fire', 'flying']), foe);
    state.phase.set('fight');
    state.rng = seq(0.99);
    await engine.resolver.performMove(moves('thunderbolt')[0], P0, O0);
    expect(state.opponentTeam()[0].currentHp).toBe(200 + 75); // ¼ of 300
    expect(logKeys(state.log())).toContain('battle.log.ability.absorb');
  });

  it('Blaze boosts Fire damage only at ≤ ⅓ HP', async () => {
    const blaze = mon(6, ['fire', 'flying'], 300, 'blaze');
    // High-HP foe so the damage roll is never clamped by a KO.
    setup(blaze, mon(3, ['grass', 'poison'], 1000));
    state.phase.set('fight');
    const fire = moves('flamethrower')[0];
    const foe = () => state.opponentTeam()[0];

    // rng per hit: accuracy, crit roll, damage roll
    state.rng = seq(0.99, 0.99, 0.999);
    state.patchSlot(P0, { currentHp: 100 }); // exactly ⅓ → Blaze active
    await engine.resolver.performMove(fire, P0, O0);
    const boosted = 1000 - foe().currentHp;
    const expectedBoosted = calc.calculateDamage(state.playerTeam()[0], foe(), fire, { atkStatMult: 1.5 }, damageRoll(() => 0.999));
    expect(boosted).toBe(expectedBoosted);

    state.patchSlot(O0, { currentHp: 1000 });
    state.patchSlot(P0, { currentHp: 300 }); // full HP → no Blaze
    state.rng = seq(0.99, 0.99, 0.999);
    await engine.resolver.performMove(fire, P0, O0);
    const normal = 1000 - foe().currentHp;
    expect(normal).toBe(calc.calculateDamage(state.playerTeam()[0], foe(), fire, {}, damageRoll(() => 0.999)));
    expect(normal).toBeLessThan(boosted);
  });
});
