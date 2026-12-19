import { MOVE_LIBRARY, Move } from '../models/move.model';
import { BattlePokemon, freshBoosts, freshStatus } from '../models/pokemon.model';
import {
  SCREEN_DOUBLES,
  SCREEN_SINGLES,
  SCREEN_TURNS,
  SPIKES_LAYERS,
  TOXIC_SPIKES_LAYERS,
  addHazardLayer,
  clearHazards,
  defogClear,
  entryHazardDamage,
  freshSideConditions,
  isGrounded,
  moveSetsHazard,
  moveSetsScreen,
  screenDamageMult,
  startScreen,
  tickScreens,
  toxicSpikesOnEntry,
} from './side-conditions';

const move = (id: string): Move => MOVE_LIBRARY.find((m) => m.showdownId === id)!;

function mon(
  types: string[],
  opts: Partial<Pick<BattlePokemon, 'maxHp' | 'item' | 'ability'>> = {},
): BattlePokemon {
  return {
    dexId: 0,
    name: 'Testo',
    maxHp: opts.maxHp ?? 300,
    currentHp: opts.maxHp ?? 300,
    types,
    status: freshStatus(),
    boosts: freshBoosts(),
    ...(opts.item ? { item: opts.item } : {}),
    ...(opts.ability ? { ability: opts.ability } : {}),
  };
}

describe('side conditions (Gen 8) - pure rules', () => {
  it('maps the hazard and screen moves and nothing else', () => {
    expect(moveSetsHazard(move('spikes'))).toBe('spikes');
    expect(moveSetsHazard(move('toxicspikes'))).toBe('toxicspikes');
    expect(moveSetsHazard(move('stealthrock'))).toBe('stealthrock');
    expect(moveSetsHazard(move('tackle'))).toBeNull();
    expect(moveSetsHazard(move('rapidspin'))).toBeNull();
    expect(moveSetsScreen(move('reflect'))).toBe('reflect');
    expect(moveSetsScreen(move('lightscreen'))).toBe('lightscreen');
    expect(moveSetsScreen(move('defog'))).toBeNull();
    expect(moveSetsScreen(move('recover'))).toBeNull();
  });

  it('stacks hazard layers up to their caps and no further', () => {
    let conds = freshSideConditions();
    for (let i = 1; i <= SPIKES_LAYERS; i++) {
      conds = addHazardLayer(conds, 'spikes')!;
      expect(conds.spikes).toBe(i);
    }
    expect(addHazardLayer(conds, 'spikes')).toBeNull();

    let toxic = freshSideConditions();
    for (let i = 1; i <= TOXIC_SPIKES_LAYERS; i++) {
      toxic = addHazardLayer(toxic, 'toxicspikes')!;
      expect(toxic.toxicSpikes).toBe(i);
    }
    expect(addHazardLayer(toxic, 'toxicspikes')).toBeNull();

    let rock = freshSideConditions();
    rock = addHazardLayer(rock, 'stealthrock')!;
    expect(rock.stealthRock).toBe(true);
    expect(addHazardLayer(rock, 'stealthrock')).toBeNull();
  });

  it('grounds everything but Flying types, Air Balloon and Levitate', () => {
    expect(isGrounded(mon(['water']))).toBe(true);
    expect(isGrounded(mon(['fire', 'flying']))).toBe(false);
    expect(isGrounded(mon(['water'], { item: 'airballoon' }))).toBe(false);
    expect(isGrounded(mon(['water'], { ability: 'levitate' }))).toBe(false);
    // Stealth Rock hits grounded and airborne alike; only the check differs.
    expect(isGrounded(mon(['water'], { ability: 'intimidate' }))).toBe(true);
  });

  it('Spikes hurt 1/8, 1/6 and 1/4 of max HP by layer count, grounded only', () => {
    const grounded = mon(['water'], { maxHp: 240 });
    const flying = mon(['water', 'flying'], { maxHp: 240 });
    expect(entryHazardDamage({ ...freshSideConditions(), spikes: 1 }, grounded)).toEqual([
      { kind: 'spikes', damage: 30 },
    ]);
    expect(entryHazardDamage({ ...freshSideConditions(), spikes: 2 }, grounded)).toEqual([
      { kind: 'spikes', damage: 40 },
    ]);
    expect(entryHazardDamage({ ...freshSideConditions(), spikes: 3 }, grounded)).toEqual([
      { kind: 'spikes', damage: 60 },
    ]);
    expect(entryHazardDamage({ ...freshSideConditions(), spikes: 3 }, flying)).toEqual([]);
    // At least 1 HP even for tiny HP pools.
    expect(entryHazardDamage({ ...freshSideConditions(), spikes: 1 }, mon(['water'], { maxHp: 4 }))).toEqual([
      { kind: 'spikes', damage: 1 },
    ]);
  });

  it('Stealth Rock hurts 1/8 max HP x Rock effectiveness, airborne included', () => {
    const conds = { ...freshSideConditions(), stealthRock: true };
    // Charizard (Fire/Flying): Rock x4 -> half of max HP.
    expect(entryHazardDamage(conds, mon(['fire', 'flying'], { maxHp: 300 }))).toEqual([
      { kind: 'stealthrock', damage: 150 },
    ]);
    // Blastoise (Water): Rock x1 -> 1/8.
    expect(entryHazardDamage(conds, mon(['water'], { maxHp: 240 }))).toEqual([
      { kind: 'stealthrock', damage: 30 },
    ]);
    // Steelix (Steel/Ground): Rock x1/4 (both types resist it).
    expect(entryHazardDamage(conds, mon(['steel', 'ground'], { maxHp: 240 }))).toEqual([
      { kind: 'stealthrock', damage: 7 },
    ]);
    // Flying types and Air Balloon holders take it too.
    expect(entryHazardDamage(conds, mon(['fire', 'flying'], { maxHp: 300 }))).toEqual([
      { kind: 'stealthrock', damage: 150 },
    ]);
    expect(entryHazardDamage(conds, mon(['water'], { maxHp: 300, item: 'airballoon' }))).toEqual([
      { kind: 'stealthrock', damage: 37 },
    ]);
  });

  it('Toxic Spikes poison by layer count, Steel is immune, Poison absorbs', () => {
    const one = { ...freshSideConditions(), toxicSpikes: 1 };
    const two = { ...freshSideConditions(), toxicSpikes: 2 };
    expect(toxicSpikesOnEntry(one, mon(['water']))).toEqual({ absorb: false, status: 'psn' });
    expect(toxicSpikesOnEntry(two, mon(['water']))).toEqual({ absorb: false, status: 'tox' });
    // Steel takes nothing and does not absorb.
    expect(toxicSpikesOnEntry(two, mon(['steel', 'ground']))).toEqual({ absorb: false, status: null });
    // A grounded Poison-type soaks the layers up.
    expect(toxicSpikesOnEntry(two, mon(['poison']))).toEqual({ absorb: true, status: null });
    // Flying types and Air Balloon holders skip them entirely.
    expect(toxicSpikesOnEntry(two, mon(['poison', 'flying']))).toEqual({ absorb: false, status: null });
    expect(toxicSpikesOnEntry(two, mon(['poison'], { item: 'airballoon' }))).toEqual({
      absorb: false,
      status: null,
    });
  });

  it('screens halve damage in singles and use 2732/4096 in doubles, crits ignore them', () => {
    const reflect = { ...freshSideConditions(), reflect: SCREEN_TURNS };
    const lightScreen = { ...freshSideConditions(), lightScreen: SCREEN_TURNS };
    expect(screenDamageMult(reflect, move('tackle'), false, false)).toBe(SCREEN_SINGLES);
    expect(screenDamageMult(reflect, move('tackle'), true, false)).toBeCloseTo(SCREEN_DOUBLES, 10);
    expect(screenDamageMult(lightScreen, move('watergun'), false, false)).toBe(SCREEN_SINGLES);
    expect(screenDamageMult(lightScreen, move('watergun'), true, false)).toBeCloseTo(
      SCREEN_DOUBLES,
      10,
    );
    // The other category is not shielded; status moves and crits ignore screens.
    expect(screenDamageMult(lightScreen, move('tackle'), false, false)).toBe(1);
    expect(screenDamageMult(reflect, move('watergun'), false, false)).toBe(1);
    expect(screenDamageMult(reflect, move('tackle'), false, true)).toBe(1);
    expect(screenDamageMult(freshSideConditions(), move('tackle'), false, false)).toBe(1);
    expect(screenDamageMult(reflect, move('splash'), false, false)).toBe(1);
  });

  it('a screen lasts 5 turns (the turn it was set counts) and cannot be stacked', () => {
    let conds = startScreen(freshSideConditions(), 'reflect')!;
    expect(conds.reflect).toBe(SCREEN_TURNS);
    expect(startScreen(conds, 'reflect')).toBeNull(); // the same screen twice fails
    // A different screen still goes up.
    conds = startScreen(conds, 'lightscreen')!;
    expect(conds.lightScreen).toBe(SCREEN_TURNS);
  });

  it('Rapid Spin clears every hazard on its own side, Defog both sides plus the target screens', () => {
    const hazards = { ...freshSideConditions(), spikes: 3, toxicSpikes: 2, stealthRock: true };
    const spun = clearHazards(hazards);
    expect(spun).toEqual({ spikes: 0, toxicSpikes: 0, stealthRock: false, stickyWeb: false, reflect: 0, lightScreen: 0 });
    const empty = freshSideConditions();
    expect(clearHazards(empty)).toBe(empty); // nothing to do

    const player = { ...hazards, reflect: SCREEN_TURNS };
    const opponent = { ...hazards, lightScreen: SCREEN_TURNS };
    const cleared = defogClear(player, opponent);
    expect(cleared.user).toEqual({ ...freshSideConditions(), reflect: SCREEN_TURNS }); // own screens stay
    expect(cleared.target).toEqual(freshSideConditions()); // hazards + the target's screens gone
  });

  it('screens count one round down at the end of the turn and report their end', () => {
    const player = { ...freshSideConditions(), reflect: SCREEN_TURNS };
    const opponent = { ...freshSideConditions(), lightScreen: SCREEN_TURNS };
    let round = tickScreens(player, opponent);
    expect(round.player.reflect).toBe(SCREEN_TURNS - 1);
    expect(round.opponent.lightScreen).toBe(SCREEN_TURNS - 1);
    expect(round.ended).toEqual([]);

    // Fast-forward to the last turn of both screens.
    for (let i = 0; i < SCREEN_TURNS - 2; i++) round = tickScreens(round.player, round.opponent);
    expect(round.player.reflect).toBe(1);
    expect(round.opponent.lightScreen).toBe(1);
    round = tickScreens(round.player, round.opponent);
    expect(round.player.reflect).toBe(0);
    expect(round.opponent.lightScreen).toBe(0);
    expect(round.ended).toEqual([
      { side: 'player', screen: 'reflect' },
      { side: 'opponent', screen: 'lightscreen' },
    ]);
  });
});
