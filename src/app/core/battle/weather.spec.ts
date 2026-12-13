import { MOVE_LIBRARY, Move } from '../models/move.model';
import { BattlePokemon, freshBoosts, freshStatus } from '../models/pokemon.model';
import { DamageCalcService } from '../services/damage-calc.service';
import { StatChangeService } from '../services/stat-change.service';
import { StatusService } from '../services/status.service';
import { Slot } from './battle-format';
import {
  WEATHER_DURATION,
  moveSetsWeather,
  rockSpdMult,
  weatherAccuracy,
  weatherChipDamage,
  weatherChipImmune,
  weatherDamageMult,
  weatherHealFraction,
} from './weather';
import { BattleEngine } from './engine/battle-engine';
import { BattleState } from './engine/battle-state';
import { Command, CommandRequest, SideController, usableMoves } from './engine/controller';
import { NpcController } from './engine/npc-controller';
import { HeadlessPresenter } from './engine/presenter';
import { applyView, viewOf } from './engine/battle-view';

const moves = (...ids: string[]): Move[] => ids.map((id) => MOVE_LIBRARY.find((m) => m.showdownId === id)!);

function mon(dexId: number, types: string[], hp = 300): BattlePokemon {
  return { dexId, name: `#${dexId}`, maxHp: hp, currentHp: hp, types, status: freshStatus(), boosts: freshBoosts() };
}

/** A player that plays a script of commands (one entry per turn, then the first usable move). */
class ScriptedPlayer implements SideController {
  constructor(private readonly script: ((req: CommandRequest) => Command)[] = []) {}
  async chooseCommands(reqs: CommandRequest[]): Promise<(Command | null)[]> {
    const turn = this.script.shift();
    const cmds: (Command | null)[] = [];
    for (const r of reqs) {
      cmds[r.slot.pos] = turn ? turn(r) : { kind: 'move', move: usableMoves(r)[0].move, target: null };
    }
    return cmds;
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

const useMove = (id: string) => (): Command => ({ kind: 'move', move: moves(id)[0], target: null });

const P0: Slot = { side: 'player', pos: 0 };
const O0: Slot = { side: 'opponent', pos: 0 };

/** An rng that hands out the given values in order (the last one repeats). */
const seq = (...vals: number[]) => {
  let i = 0;
  return () => vals[Math.min(i++, vals.length - 1)];
};

const logKeys = (l: unknown): string[] =>
  l == null
    ? []
    : Array.isArray((l as { join?: unknown[] }).join)
      ? (l as { join: unknown[] }).join.flatMap(logKeys)
      : [(l as { key: string }).key];

describe('weather (Gen 8) - pure rules', () => {
  it('maps the weather-setting moves and nothing else', () => {
    expect(moveSetsWeather(moves('raindance')[0])).toBe('rain');
    expect(moveSetsWeather(moves('sunnyday')[0])).toBe('sun');
    expect(moveSetsWeather(moves('sandstorm')[0])).toBe('sand');
    expect(moveSetsWeather(moves('hail')[0])).toBe('hail');
    expect(moveSetsWeather(moves('tackle')[0])).toBeNull();
    expect(moveSetsWeather(moves('moonlight')[0])).toBeNull();
  });

  it('sun boosts Fire ×1.5 and halves Water, rain the reverse', () => {
    expect(weatherDamageMult('sun', 'Fire')).toBe(1.5);
    expect(weatherDamageMult('sun', 'Water')).toBe(0.5);
    expect(weatherDamageMult('rain', 'Water')).toBe(1.5);
    expect(weatherDamageMult('rain', 'Fire')).toBe(0.5);
    expect(weatherDamageMult('sand', 'Fire')).toBe(1);
    expect(weatherDamageMult('hail', 'Water')).toBe(1);
    expect(weatherDamageMult(null, 'Fire')).toBe(1);
  });

  it('sandstorm / hail chip 1/16 max HP (min 1); sun and rain chip nothing', () => {
    expect(weatherChipDamage('sand', 300)).toBe(18);
    expect(weatherChipDamage('hail', 300)).toBe(18);
    expect(weatherChipDamage('sand', 10)).toBe(1);
    expect(weatherChipDamage('sun', 300)).toBe(0);
    expect(weatherChipDamage('rain', 300)).toBe(0);
    expect(weatherChipDamage(null, 300)).toBe(0);
  });

  it('chip immunity: sand spares Rock / Ground / Steel, hail spares Ice', () => {
    expect(weatherChipImmune('sand', ['Rock'])).toBeTrue();
    expect(weatherChipImmune('sand', ['Ground', 'Flying'])).toBeTrue();
    expect(weatherChipImmune('sand', ['Steel'])).toBeTrue();
    expect(weatherChipImmune('sand', ['Fire', 'Flying'])).toBeFalse();
    expect(weatherChipImmune('hail', ['Ice'])).toBeTrue();
    expect(weatherChipImmune('hail', ['Water'])).toBeFalse();
    expect(weatherChipImmune('rain', ['Fire'])).toBeFalse();
  });

  it('sandstorm gives Rock-types ×1.5 Special Defense', () => {
    expect(rockSpdMult('sand', ['Rock'])).toBe(1.5);
    expect(rockSpdMult('sand', ['Fire'])).toBe(1);
    expect(rockSpdMult('rain', ['Rock'])).toBe(1);
    expect(rockSpdMult(null, ['Rock'])).toBe(1);
  });

  it('Moonlight / Synthesis / Morning Sun heal ½ clear, ⅔ in sun, ¼ in other weather', () => {
    expect(weatherHealFraction(null)).toBe(0.5);
    expect(weatherHealFraction('sun')).toBeCloseTo(2 / 3);
    expect(weatherHealFraction('rain')).toBe(0.25);
    expect(weatherHealFraction('sand')).toBe(0.25);
    expect(weatherHealFraction('hail')).toBe(0.25);
  });

  it('Thunder / Hurricane never miss in rain and drop to 50 % in sun; Blizzard never misses in hail', () => {
    expect(weatherAccuracy(moves('thunder')[0], 'rain')).toBe(1);
    expect(weatherAccuracy(moves('hurricane')[0], 'rain')).toBe(1);
    expect(weatherAccuracy(moves('thunder')[0], 'sun')).toBe(0.5);
    expect(weatherAccuracy(moves('hurricane')[0], 'sun')).toBe(0.5);
    expect(weatherAccuracy(moves('blizzard')[0], 'hail')).toBe(1);
    expect(weatherAccuracy(moves('thunder')[0], null)).toBeNull();
    expect(weatherAccuracy(moves('tackle')[0], 'rain')).toBeNull();
  });
});

describe('weather (Gen 8) - damage, accuracy, healing hooks', () => {
  const calc = new DamageCalcService();
  const attacker = mon(6, ['Fire', 'Flying']); // STAB on Fire moves
  const foe = mon(3, ['Grass', 'Poison']);
  const rockFoe = mon(74, ['Rock', 'Ground'], 400);

  it('rain boosts Water and weakens Fire damage; sun the reverse', () => {
    const water = moves('watergun')[0];
    const fire = moves('ember')[0];
    const clearWater = calc.calculateDamage(attacker, foe, water, {}, 1);
    const rainWater = calc.calculateDamage(attacker, foe, water, { weather: 'rain' }, 1);
    const clearFire = calc.calculateDamage(attacker, foe, fire, {}, 1);
    const sunFire = calc.calculateDamage(attacker, foe, fire, { weather: 'sun' }, 1);
    const rainFire = calc.calculateDamage(attacker, foe, fire, { weather: 'rain' }, 1);
    // Expected values equal @pkmn/sim Gen 8's damage with the roll forced to
    // 100% (the weather modifier pokes into the integer base before STAB /
    // effectiveness, so it is no longer floor(final × 1.5) of the unmodified
    // hit): watergun 19 clear / 28 rain, ember 114 clear / 170 sun / 56 rain.
    expect(clearWater).toBe(19);
    expect(rainWater).toBe(28);
    expect(clearFire).toBe(114);
    expect(sunFire).toBe(170);
    expect(rainFire).toBe(56);
  });

  it('sandstorm halves a Rock-type\'s taken special damage via ×1.5 SpD, and only for Rock', () => {
    const special = moves('watergun')[0];
    const clear = calc.calculateDamage(attacker, rockFoe, special, {}, 1);
    const sand = calc.calculateDamage(attacker, rockFoe, special, { weather: 'sand' }, 1);
    expect(sand).toBeLessThan(clear);
    // a non-Rock defender in sandstorm takes the same as clear
    const clearFoe = calc.calculateDamage(attacker, foe, special, {}, 1);
    const sandFoe = calc.calculateDamage(attacker, foe, special, { weather: 'sand' }, 1);
    expect(sandFoe).toBe(clearFoe);
  });

  it('hitChance applies the weather accuracy overrides', () => {
    const thunder = moves('thunder')[0];
    expect(calc.hitChance(thunder, attacker, foe, 'rain')).toBe(1);
    expect(calc.hitChance(thunder, attacker, foe, 'sun')).toBe(0.5);
    expect(calc.hitChance(thunder, attacker, foe, null)).toBeCloseTo(0.7);
  });

  it('Moonlight heals ⅔ in sun, ¼ in rain, ½ under clear sky', () => {
    const moonlight = moves('moonlight')[0];
    const user = mon(6, ['Fire', 'Flying'], 300);
    const hurt = { ...user, currentHp: 100 };
    expect(calc.calculateRecovery(moonlight, hurt, 0, 'sun').amount).toBe(Math.round(300 * (2 / 3)));
    expect(calc.calculateRecovery(moonlight, hurt, 0, 'rain').amount).toBe(Math.round(300 * 0.25));
    expect(calc.calculateRecovery(moonlight, hurt, 0, null).amount).toBe(150);
  });
});

describe('weather (Gen 8) - engine', () => {
  const calc = new DamageCalcService();
  let state: BattleState;
  let engine: BattleEngine;
  let player: SideController;

  function setup(partySize: number, seed: string, opponentHp = 300): void {
    state = new BattleState(calc);
    const presenter = new HeadlessPresenter();
    const ai = (side: 'player' | 'opponent') => new NpcController(state, calc, side, async () => {});
    player = ai('player');
    const controllers = {
      player: {
        chooseCommands: (r: CommandRequest[], a: boolean) => player.chooseCommands(r, a),
        chooseReplacement: (s: Slot, o: number[]) => player.chooseReplacement(s, o),
        chooseBatonTaker: (s: Slot, o: number[]) => player.chooseBatonTaker(s, o),
        choosePivotTaker: (s: Slot, o: number[]) => player.choosePivotTaker(s, o),
      },
      opponent: ai('opponent'),
    };
    engine = new BattleEngine(state, presenter, controllers, calc, new StatusService(), new StatChangeService());
    state.format.set('singles');
    state.playerTeam.set(Array.from({ length: partySize }, () => mon(6, ['Fire', 'Flying'])));
    state.opponentTeam.set(Array.from({ length: partySize }, () => mon(3, ['Grass', 'Poison'], opponentHp)));
    state.playerMovesets.set(state.playerTeam().map(() => moves('sandstorm', 'splash', 'fireblast', 'swift')));
    state.opponentMovesets.set(state.opponentTeam().map(() => moves('vinewhip', 'sludgebomb')));
    state.activePlayer.set(state.initialActive(partySize));
    state.activeOpponent.set(state.initialActive(partySize));
    state.reseed(seed);
  }

  async function fight(): Promise<void> {
    state.phase.set('fight');
    await engine.run();
  }

  it('Rain Dance sets rain for 5 turns and logs it; using it again fails; Sunny Day replaces it', async () => {
    setup(1, 'weather-set');
    await engine.resolver.performMove(moves('raindance')[0], P0, null);
    expect(state.weather()).toEqual({ kind: 'rain', turns: WEATHER_DURATION });
    expect(logKeys(state.log())).toContain('battle.log.weather.start.rain');

    await engine.resolver.performMove(moves('raindance')[0], P0, null);
    expect(logKeys(state.log())).toContain('battle.log.failed');
    expect(state.weather()).toEqual({ kind: 'rain', turns: WEATHER_DURATION });

    await engine.resolver.performMove(moves('sunnyday')[0], P0, null);
    expect(state.weather()).toEqual({ kind: 'sun', turns: WEATHER_DURATION });
    expect(logKeys(state.log())).toContain('battle.log.weather.start.sun');
  });

  it('weather lasts 5 turns counting the turn it was set, then ends', () => {
    setup(1, 'weather-tick');
    expect(state.tickWeather()).toBeNull(); // clear sky: nothing to tick
    state.setWeather('sand');
    for (let i = 0; i < WEATHER_DURATION - 1; i++) {
      expect(state.tickWeather()).toBeNull();
      expect(state.weather()?.kind).toBe('sand');
    }
    expect(state.tickWeather()).toBe('sand'); // the 5th turn was the last
    expect(state.weather()).toBeNull();
  });

  it('Thunder always hits in rain even on a roll that would miss its 70 % accuracy', async () => {
    setup(1, 'weather-thunder');
    state.setWeather('rain');
    state.rng = seq(0.999, 0.99, 0.999); // accuracy roll 0.999 (would miss at 70 %), no crit, max damage
    await engine.resolver.performMove(moves('thunder')[0], P0, O0);
    expect(state.opponentTeam()[0].currentHp).toBeLessThan(300);
    expect(logKeys(state.log())).not.toContain('battle.log.missed');
  });

  it('sun boosts the damage of a Fire move through the resolver', async () => {
    setup(1, 'weather-dmg');
    const ember = moves('ember')[0];
    const foe = () => state.opponentTeam()[0];

    state.rng = seq(0.99, 0.99, 0.999); // hit, no crit, max damage roll (0.999 → factor 1.0)
    await engine.resolver.performMove(ember, P0, O0);
    const clearDealt = 300 - foe().currentHp;

    state.patchSlot(O0, { currentHp: 300 });
    state.setWeather('sun');
    state.rng = seq(0.99, 0.99, 0.999);
    await engine.resolver.performMove(ember, P0, O0);
    const sunDealt = 300 - foe().currentHp;

    expect(sunDealt).toBe(calc.calculateDamage(state.playerTeam()[0], foe(), ember, { weather: 'sun' }, 1));
    expect(sunDealt).toBeGreaterThan(clearDealt);
  });

  it('Moonlight heals ⅔ in sun through the resolver (¼ in rain, ½ clear)', async () => {
    setup(1, 'weather-heal');
    const moonlight = moves('moonlight')[0];
    state.patchSlot(P0, { currentHp: 100 });

    state.setWeather('sun');
    await engine.resolver.performMove(moonlight, P0, null);
    expect(state.playerTeam()[0].currentHp).toBe(100 + Math.round(300 * (2 / 3)));

    state.patchSlot(P0, { currentHp: 100 });
    state.setWeather('rain');
    await engine.resolver.performMove(moonlight, P0, null);
    expect(state.playerTeam()[0].currentHp).toBe(100 + Math.round(300 * 0.25));
  });

  it('a full battle: sandstorm chips both sides each turn and ends after 5 turns with a log line', async () => {
    // A frail foe (32 HP): the chip (2 per turn, ×5 turns) leaves it at 22 HP,
    // and Swift's minimum roll (well above that) ends the battle on turn 6 -
    // deterministic under any seed. The player is bulky and Poison-typed, so
    // the foe's Sludge Bomb can neither poison it nor end the battle early
    // (the rng stream legitimately shifted when status-only secondaries
    // stopped drawing in StatChangeService).
    setup(1, 'weather-battle', 32);
    // bulky player, immune to the foe's poison
    state.playerTeam.update((t) =>
      t.map((p) => ({ ...p, maxHp: 3000, currentHp: 3000, types: ['poison', 'ghost'] })),
    );
    player = new ScriptedPlayer([
      useMove('sandstorm'),
      useMove('splash'),
      useMove('splash'),
      useMove('splash'),
      useMove('splash'),
      useMove('swift'),
    ]);
    const lines: string[] = [];
    const set = state.log.set.bind(state.log);
    spyOn(state.log, 'set').and.callFake((l) => {
      lines.push(...logKeys(l));
      set(l);
    });
    await fight();

    expect(state.outcome()).toBe('win');
    expect(lines).toContain('battle.log.weather.start.sand');
    expect(lines.filter((k) => k === 'battle.log.weather.sandChip').length).toBeGreaterThanOrEqual(2);
    expect(lines).toContain('battle.log.weather.end.sand');
    expect(state.weather()).toBeNull(); // it ran out on turn 5, before the KO on turn 6
  });

  it('the weather travels in the multiplayer battle view', () => {
    setup(1, 'weather-view');
    expect(viewOf(state).weather).toBeNull();
    state.setWeather('hail');
    const view = viewOf(state);
    expect(view.weather).toEqual({ kind: 'hail', turns: WEATHER_DURATION });

    const guest = new BattleState(calc);
    applyView(guest, { weather: view.weather });
    expect(guest.weather()).toEqual({ kind: 'hail', turns: WEATHER_DURATION });
    applyView(guest, { weather: null });
    expect(guest.weather()).toBeNull();
  });
});
