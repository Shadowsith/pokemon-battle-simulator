import { MOVE_LIBRARY, Move } from '../models/move.model';
import { BattlePokemon, freshBoosts, freshStatus } from '../models/pokemon.model';
import { BagItem, bagItem } from '../models/bag-item.model';
import { applyBagItem, BagItemContext, canUseOn } from './bag-effects';

const move = (id: string): Move => MOVE_LIBRARY.find((m) => m.showdownId === id)!;

function mon(hp: number, maxHp = 300, major: BattlePokemon['status']['major'] = null): BattlePokemon {
  return {
    dexId: 6,
    name: '#6',
    maxHp,
    currentHp: hp,
    types: ['fire', 'flying'],
    status: { ...freshStatus(), major },
    boosts: freshBoosts(),
  };
}

const ctx = (moves: Move[], pp: Record<string, number> | null = null, maxPp = 10): BagItemContext => ({
  moves,
  ppOf: (id) => (pp ? (pp[id] ?? maxPp) : null),
  maxPp: () => maxPp,
});

const item = (id: string): BagItem => bagItem(id)!;

describe('bag item rules: canUseOn', () => {
  it('heal items need a living Pokémon that is not at full HP (Full Restore also works for its cures)', () => {
    const potion = item('potion');
    expect(canUseOn(potion, mon(100), null, ctx([]))).toBeTrue();
    expect(canUseOn(potion, mon(300), null, ctx([]))).toBeFalse();
    expect(canUseOn(potion, mon(0), null, ctx([]))).toBeFalse();
    // Full Restore at full HP is still usable when it can cure a status.
    expect(canUseOn(item('fullrestore'), mon(300), null, ctx([]))).toBeFalse();
    expect(canUseOn(item('fullrestore'), mon(300, 300, 'brn'), null, ctx([]))).toBeTrue();
  });

  it('cure items need a matching major status or confusion', () => {
    expect(canUseOn(item('awakening'), mon(100, 300, 'slp'), null, ctx([]))).toBeTrue();
    expect(canUseOn(item('awakening'), mon(100, 300, 'brn'), null, ctx([]))).toBeFalse();
    expect(canUseOn(item('fullheal'), mon(100, 300, 'par'), null, ctx([]))).toBeTrue();
    const confused = mon(100);
    confused.status.confusionTurns = 2;
    expect(canUseOn(item('fullheal'), confused, null, ctx([]))).toBeTrue();
    expect(canUseOn(item('antidote'), confused, null, ctx([]))).toBeFalse();
  });

  it('revives need a fainted Pokémon', () => {
    expect(canUseOn(item('revive'), mon(0), null, ctx([]))).toBeTrue();
    expect(canUseOn(item('revive'), mon(1), null, ctx([]))).toBeFalse();
  });

  it('PP items need a move that is missing PP; untracked PP (NPC) never qualifies', () => {
    const moves = [move('flamethrower'), move('ember')];
    const ether = item('ether');
    expect(canUseOn(ether, mon(100), 'flamethrower', ctx(moves, { flamethrower: 3 }))).toBeTrue();
    expect(canUseOn(ether, mon(100), 'flamethrower', ctx(moves, { flamethrower: 10 }))).toBeFalse();
    expect(canUseOn(ether, mon(100), 'flamethrower', ctx(moves, null))).toBeFalse();
    // Without a chosen move, any move missing PP makes it usable.
    expect(canUseOn(ether, mon(100), null, ctx(moves, { flamethrower: 10, ember: 0 }))).toBeTrue();
    expect(canUseOn(item('elixir'), mon(100), null, ctx(moves, { flamethrower: 10, ember: 0 }))).toBeTrue();
    expect(canUseOn(item('elixir'), mon(100), null, ctx(moves, { flamethrower: 10, ember: 10 }))).toBeFalse();
  });

  it('X items need a living active Pokémon whose stat is not maxed', () => {
    const x = item('xattack');
    expect(canUseOn(x, mon(100), null, ctx([]))).toBeTrue();
    const maxed = mon(100);
    maxed.boosts.atk = 6;
    expect(canUseOn(x, maxed, null, ctx([]))).toBeFalse();
    expect(canUseOn(x, mon(0), null, ctx([]))).toBeFalse();
  });
});

describe('bag item rules: applyBagItem', () => {
  it('a potion heals by its amount, clamped at max HP', () => {
    const r = applyBagItem(item('potion'), mon(290), null, ctx([]));
    expect(r.patch.currentHp).toBe(300);
    expect(r.log).toEqual({ key: 'battle.log.bag.healFull', params: { name: { species: 6, name: '#6' } } });
    const r2 = applyBagItem(item('hyperpotion'), mon(100), null, ctx([]));
    expect(r2.patch.currentHp).toBe(300);
    const r3 = applyBagItem(item('potion'), mon(100), null, ctx([]));
    expect(r3.patch.currentHp).toBe(120);
  });

  it('Full Restore heals fully and cures the major status', () => {
    const r = applyBagItem(item('fullrestore'), mon(50, 300, 'tox'), null, ctx([]));
    expect(r.patch.currentHp).toBe(300);
    expect(r.patch.status?.major).toBeNull();
    expect(r.patch.status?.toxicTurns).toBe(0);
  });

  it('a cure clears exactly the matching status (sleep wakes, confusion ends)', () => {
    const sleeping = mon(100, 300, 'slp');
    sleeping.status.sleepTurns = 2;
    const r = applyBagItem(item('awakening'), sleeping, null, ctx([]));
    expect(r.patch.status?.major).toBeNull();
    expect(r.patch.status?.sleepTurns).toBe(0);
    expect(r.log).toEqual({ key: 'battle.log.bag.wokeUp', params: { name: { species: 6, name: '#6' } } });
  });

  it('a revive brings a fainted Pokémon back at its fraction of max HP, status cleared', () => {
    const fainted = mon(0, 300, 'brn');
    const r = applyBagItem(item('revive'), fainted, null, ctx([]));
    expect(r.patch.currentHp).toBe(150);
    expect(r.patch.status?.major).toBeNull();
    expect('key' in r.log && r.log.key).toBe('battle.log.bag.revived');
    expect(applyBagItem(item('maxrevive'), fainted, null, ctx([])).patch.currentHp).toBe(300);
  });

  it('Äther restores 10 PP to the chosen move only; Elixier to all moves', () => {
    const moves = [move('flamethrower'), move('ember')];
    const c = ctx(moves, { flamethrower: 2, ember: 5 }, 40);
    const r = applyBagItem(item('ether'), mon(100), 'flamethrower', c);
    expect(r.pp).toEqual({ flamethrower: 12 });
    const rAll = applyBagItem(item('elixir'), mon(100), null, ctx(moves, { flamethrower: 2, ember: 5 }, 40));
    expect(rAll.pp).toEqual({ flamethrower: 12, ember: 15 });
    const rMax = applyBagItem(item('maxether'), mon(100), 'ember', ctx(moves, { flamethrower: 2, ember: 5 }, 40));
    expect(rMax.pp).toEqual({ ember: 40 });
  });

  it('an X item raises the stat by two stages (Gen 7+), capped at +6', () => {
    const r = applyBagItem(item('xattack'), mon(100), null, ctx([]));
    expect(r.patch.boosts?.atk).toBe(2);
    const high = mon(100);
    high.boosts.atk = 5;
    expect(applyBagItem(item('xattack'), high, null, ctx([])).patch.boosts?.atk).toBe(6);
    expect(applyBagItem(item('xaccuracy'), mon(100), null, ctx([])).patch.boosts?.accuracy).toBe(2);
  });
});
