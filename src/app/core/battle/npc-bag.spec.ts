import { MOVE_LIBRARY, Move } from '../models/move.model';
import { BattlePokemon, freshBoosts, freshStatus } from '../models/pokemon.model';
import { Bag } from './bag';
import { chooseNpcBagItem, NpcBagCalc, NpcBagContext } from './npc-bag';

const move = (id: string): Move => MOVE_LIBRARY.find((m) => m.showdownId === id)!;

function mon(hp: number, maxHp = 300, major: BattlePokemon['status']['major'] = null): BattlePokemon {
  return {
    dexId: 6,
    name: `#${hp}`,
    maxHp,
    currentHp: hp,
    types: ['fire', 'flying'],
    status: { ...freshStatus(), major },
    boosts: freshBoosts(),
  };
}

/** A stub damage calc: every damaging move deals `damage`. */
const calc = (damage: number): NpcBagCalc => ({
  basePower: (m) => (m.showdownId === 'tackle' ? 40 : 0),
  calculateDamage: () => damage,
});

function ctx(over: Partial<NpcBagContext>): NpcBagContext {
  const team = over.team ?? [mon(100), mon(0)];
  return {
    bag: Bag.from({}),
    userIdx: 0,
    user: team[0],
    team,
    movesOf: () => [move('tackle')],
    ppOf: () => null,
    maxPp: () => 10,
    foes: [{ mon: mon(300), moves: [move('tackle')] }],
    calc: calc(50),
    rng: () => 0.5,
    turn: 1,
    uses: [],
    maxUses: 0,
    ...over,
  };
}

describe('chooseNpcBagItem', () => {
  it('heals a Pokémon in danger when the heal is meaningful and the foe cannot KO it back', () => {
    const c = ctx({
      bag: Bag.from({ hyperpotion: 1, maxpotion: 1 }),
      user: mon(90), // 30 % of 300
      team: [mon(90), mon(0)],
      calc: calc(50), // after healing to 290 the foe deals 50 < 290
    });
    // Hypertrank (200) heals enough (>= 40 % of max) and is preferred over Top-Trank.
    expect(chooseNpcBagItem(c)).toEqual({ itemId: 'hyperpotion', target: 0 });
  });

  it('does not heal when the foe would KO the Pokémon right after the heal anyway', () => {
    const c = ctx({
      bag: Bag.from({ hyperpotion: 1 }),
      user: mon(90),
      team: [mon(90), mon(0)],
      calc: calc(400), // KO even after the heal
    });
    expect(chooseNpcBagItem(c)).toBeNull();
  });

  it('does not heal twice in a row (anti-stall)', () => {
    const c = ctx({
      bag: Bag.from({ hyperpotion: 2 }),
      user: mon(90),
      team: [mon(90), mon(0)],
      turn: 5,
      uses: [{ turn: 4, itemId: 'hyperpotion' }],
    });
    expect(chooseNpcBagItem(c)).toBeNull();
  });

  it('respects the per-battle use limit', () => {
    const c = ctx({
      bag: Bag.from({ awakening: 1 }),
      user: mon(100, 300, 'slp'),
      team: [mon(100, 300, 'slp'), mon(0)],
      uses: [{ turn: 1, itemId: 'awakening' }],
      maxUses: 1,
    });
    expect(chooseNpcBagItem(c)).toBeNull();
  });

  it('cures sleep on the active Pokémon when it still has a damaging move', () => {
    const c = ctx({
      bag: Bag.from({ awakening: 1 }),
      user: mon(100, 300, 'slp'),
      team: [mon(100, 300, 'slp'), mon(0)],
    });
    expect(chooseNpcBagItem(c)).toEqual({ itemId: 'awakening', target: 0 });
  });

  it('revives the strongest fainted bench member when the active one is safe', () => {
    const c = ctx({
      bag: Bag.from({ revive: 1, maxrevive: 1 }),
      user: mon(250), // 83 % HP — not in danger
      team: [mon(250), mon(0, 400), mon(0, 200)],
      calc: calc(10),
    });
    expect(chooseNpcBagItem(c)).toEqual({ itemId: 'maxrevive', target: 1 });
  });

  it('uses an X item early at high HP, but not more than twice per battle', () => {
    const early = ctx({
      bag: Bag.from({ xattack: 2 }),
      user: mon(280),
      team: [mon(280), mon(0)],
      turn: 2,
    });
    expect(chooseNpcBagItem(early)).toEqual({ itemId: 'xattack', target: 0 });
    const twice = ctx({
      bag: Bag.from({ xattack: 2 }),
      user: mon(280),
      team: [mon(280), mon(0)],
      turn: 2,
      uses: [
        { turn: 1, itemId: 'xattack' },
        { turn: 1, itemId: 'xattack' },
      ],
    });
    expect(chooseNpcBagItem(twice)).toBeNull();
  });

  it('returns null with an empty bag', () => {
    expect(chooseNpcBagItem(ctx({ bag: Bag.from({}) }))).toBeNull();
  });
});
