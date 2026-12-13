import { TestBed } from '@angular/core/testing';
import { DamageCalcService } from '../services/damage-calc.service';
import { MOVE_LIBRARY, Move } from '../models/move.model';
import { BattlePokemon, freshBoosts, freshStatus } from '../models/pokemon.model';
import { FieldView, Slot, slotKey } from './battle-format';
import { chooseNpcMove, pickSwitchIn, scoreMove } from './npc-ai';

const move = (id: string): Move => MOVE_LIBRARY.find((m) => m.showdownId === id)!;

function mon(dexId: number, types: string[], hpFrac = 1): BattlePokemon {
  return {
    dexId,
    name: `#${dexId}`,
    maxHp: 300,
    currentHp: Math.round(300 * hpFrac),
    types,
    status: freshStatus(),
    boosts: freshBoosts()
  };
}

const O0: Slot = { side: 'opponent', pos: 0 };
const O1: Slot = { side: 'opponent', pos: 1 };
const P0: Slot = { side: 'player', pos: 0 };
const P1: Slot = { side: 'player', pos: 1 };

describe('NPC AI', () => {
  let calc: DamageCalcService;
  const noRandom = () => 0.5; // never the 15 % free pick, never the defensive rolls

  beforeEach(() => {
    TestBed.configureTestingModule({});
    calc = TestBed.inject(DamageCalcService);
  });

  function ctx(mons: Record<string, BattlePokemon>, format: 'singles' | 'doubles', user: Slot, moves: string[]) {
    const field: FieldView = { format, alive: (s) => (mons[slotKey(s)]?.currentHp ?? 0) > 0 };
    return {
      calc,
      field,
      slot: user,
      user: mons[slotKey(user)],
      moves: moves.map(move),
      monAt: (s: Slot) => mons[slotKey(s)] ?? null,
      allyMoves: [] as Move[],
      protectStreak: 0,
      rng: noRandom
    };
  }

  it('targets the foe its move hits super-effectively', () => {
    const mons = {
      o0: mon(9, ['water']), // Blastoise
      p0: mon(3, ['grass', 'poison']), // Venusaur
      p1: mon(6, ['fire', 'flying']) // Charizard
    };
    const choice = chooseNpcMove(ctx(mons, 'doubles', O0, ['surf', 'hydropump', 'tackle']));
    expect(['surf', 'hydropump']).toContain(choice.move.showdownId);
    if (choice.move.showdownId === 'hydropump') expect(choice.target).toEqual(P1);
  });

  it('avoids Earthquake when it would hit its own partner hard', () => {
    const mons = {
      o0: mon(248, ['rock', 'dark']), // Tyranitar
      o1: mon(6, ['fire'], 1), // a Fire partner that Earthquake hurts
      p0: mon(143, ['normal']),
      p1: mon(143, ['normal'])
    };
    const withAlly = chooseNpcMove(ctx(mons, 'doubles', O0, ['earthquake', 'rockslide']));
    expect(withAlly.move.showdownId).toBe('rockslide');
  });

  it('is happy to Earthquake next to a Flying partner', () => {
    const mons = {
      o0: mon(248, ['rock', 'dark']),
      o1: mon(6, ['fire', 'flying']), // immune to Ground
      p0: mon(135, ['electric']),
      p1: mon(135, ['electric'])
    };
    expect(chooseNpcMove(ctx(mons, 'doubles', O0, ['earthquake', 'rockslide'])).move.showdownId).toBe('earthquake');
  });

  it('skips Substitute with a doll already up or too little HP', () => {
    const mons = { o0: mon(9, ['water']), p0: mon(3, ['grass', 'poison']) };
    const withDoll = chooseNpcMove({ ...ctx(mons, 'singles', O0, ['substitute', 'growl']), hasSubstitute: true });
    expect(withDoll.move.showdownId).toBe('growl');
    const low = { o0: mon(9, ['water'], 0.2), p0: mon(3, ['grass', 'poison']) };
    expect(chooseNpcMove(ctx(low, 'singles', O0, ['substitute', 'growl'])).move.showdownId).toBe('growl');
  });

  it('skips Baton Pass without a reserve to pass to', () => {
    const mons = { o0: mon(9, ['water']), p0: mon(3, ['grass', 'poison']) };
    const last = chooseNpcMove({ ...ctx(mons, 'singles', O0, ['batonpass', 'growl']), ownReserves: 0 });
    expect(last.move.showdownId).toBe('growl');
  });

  it('skips Whirlwind when the foe has no reserves left', () => {
    const mons = { o0: mon(9, ['water']), p0: mon(3, ['grass', 'poison']) };
    const last = chooseNpcMove({ ...ctx(mons, 'singles', O0, ['whirlwind', 'growl']), foeReserves: 0 });
    expect(last.move.showdownId).toBe('growl');
  });

  it('picks the best switch-in against the remaining foes', () => {
    const team = [mon(6, ['fire', 'flying'], 0), mon(9, ['water']), mon(3, ['grass', 'poison'])];
    const sets = [[move('flamethrower')], [move('surf')], [move('gigadrain')]];
    expect(pickSwitchIn(calc, team, sets, [mon(76, ['rock', 'ground'])], new Set([0]))).toBe(1);
    expect(pickSwitchIn(calc, team, sets, [mon(76, ['rock', 'ground'])], new Set([0, 1, 2]))).toBe(-1);
  });

  it('a Magnet holder prefers its Electric move over an equally strong neutral one', () => {
    const pika = { ...mon(26, ['electric']), item: 'magnet' }; // Raichu
    const mons = { o0: pika, p0: mon(143, ['normal']) };
    const picks = new Set(
      Array.from({ length: 10 }, () => chooseNpcMove(ctx(mons, 'singles', O0, ['thunderbolt', 'icebeam'])).move.showdownId)
    );
    expect([...picks]).toEqual(['thunderbolt']);
  });

  it('scores Knock Off x1.5 against a foe holding a removable item, x1 without one', () => {
    const user = mon(68, ['fighting']); // Machamp
    const withItem = { ...mon(143, ['normal']), item: 'leftovers' };
    const bare = mon(143, ['normal']);
    const knockOff = move('knockoff');
    expect(scoreMove(calc, knockOff, user, withItem)).toBe(1.5 * scoreMove(calc, knockOff, user, bare));
    // a Mega Stone on its own species line gets no boost either
    const charizard = { ...mon(6, ['fire', 'flying']), item: 'charizarditex' };
    expect(scoreMove(calc, knockOff, user, charizard)).toBe(scoreMove(calc, knockOff, user, mon(6, ['fire', 'flying'])));
  });

  it('picks Trick only to get rid of its Choice item onto a foe with a different one', () => {
    const trick = ['trick', 'growl'];
    // the user holds a Choice Band and the foe a removable, non-Choice item: worth it
    const banded = { ...mon(65, ['psychic']), item: 'choiceband' }; // Alakazam
    const foe = { ...mon(143, ['normal']), item: 'leftovers' };
    expect(chooseNpcMove(ctx({ o0: banded, p0: foe }, 'singles', O0, trick)).move.showdownId).toBe('trick');
    // the foe's item is the same kind (a Choice item): swapping is pointless
    const scarfed = { ...mon(143, ['normal']), item: 'choicescarf' };
    expect(chooseNpcMove(ctx({ o0: banded, p0: scarfed }, 'singles', O0, trick)).move.showdownId).toBe('growl');
    // the foe holds nothing / an unremovable item: not worth a pick
    expect(chooseNpcMove(ctx({ o0: banded, p0: mon(143, ['normal']) }, 'singles', O0, trick)).move.showdownId).toBe('growl');
    const stoned = { ...mon(6, ['fire', 'flying']), item: 'charizarditex' };
    expect(chooseNpcMove(ctx({ o0: banded, p0: stoned }, 'singles', O0, trick)).move.showdownId).toBe('growl');
    // without a Choice item the user has no reason to Trick
    expect(chooseNpcMove(ctx({ o0: mon(65, ['psychic']), p0: foe }, 'singles', O0, trick)).move.showdownId).toBe('growl');
    // the swap would fail (review finding 1/3): the foe's Charizardite X cannot land
    // on the user's own species, so the AI must not pick the Trick (probed live)
    const selfStone = { ...mon(6, ['fire', 'flying']), item: 'choiceband' }; // Charizard
    const stoneFoe = { ...mon(143, ['normal']), item: 'charizarditex' }; // Snorlax holding Charizardite X
    expect(chooseNpcMove(ctx({ o0: selfStone, p0: stoneFoe }, 'singles', O0, trick)).move.showdownId).toBe('growl');
  });
});
