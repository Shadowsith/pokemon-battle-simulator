import { MOVE_DEX } from './move-dex';
import { TestBed } from '@angular/core/testing';
import { MOVE_LIBRARY, Move } from '../models/move.model';
import { ITEMS, heldItem } from '../models/item.model';
import { DamageCalcService } from '../services/damage-calc.service';
import { seededRng } from './engine/rng';
import { isUsefulItem, pickNpcItem } from './npc-items';

const move = (id: string): Move => MOVE_LIBRARY.find((m) => m.showdownId === id)!;

describe('NPC item picks', () => {
  let calc: DamageCalcService;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    calc = TestBed.inject(DamageCalcService);
  });

  it('always picks a known item that fits the Pokémon', () => {
    const blastoise = { types: ['Water'], stats: calc.statLine(9), moves: ['surf', 'icebeam', 'earthquake'].map(move) };
    for (let i = 0; i < 20; i++) {
      const id = pickNpcItem(blastoise, new Set());
      expect(heldItem(id)).withContext(String(id)).toBeDefined();
    }
  });

  it('prefers the main STAB type booster / gem when nothing else fits', () => {
    const golduck = { types: ['Water'], stats: calc.statLine(55), moves: ['surf', 'hydropump', 'icebeam'].map(move) };
    const picks = new Set(Array.from({ length: 30 }, () => pickNpcItem(golduck, new Set())));
    expect([...picks].some((id) => id === 'mysticwater' || id === 'watergem')).toBe(true);
  });

  it('never repeats an item already used in the team', () => {
    const mon = { types: ['Electric'], stats: calc.statLine(135), moves: ['thunderbolt', 'shadowball'].map(move) };
    const used = new Set<string>();
    for (let i = 0; i < 6; i++) {
      const id = pickNpcItem(mon, used);
      expect(id).not.toBeNull();
      expect(used.has(id!)).toBe(false);
      used.add(id!);
    }
  });

  it('only gives a booster or gem with a damaging move of its type', () => {
    const golduck = { types: ['Water'], stats: calc.statLine(55), moves: ['surf', 'icebeam', 'calmmind'].map(move) };
    expect(isUsefulItem('mysticwater', golduck)).toBe(true);
    expect(isUsefulItem('watergem', golduck)).toBe(true);
    expect(isUsefulItem('nevermeltice', golduck)).toBe(true);
    expect(isUsefulItem('charcoal', golduck)).toBe(false);
    expect(isUsefulItem('firegem', golduck)).toBe(false);
    // A status move of the type doesn't count.
    const toxicSet = { types: ['Water'], stats: null, moves: ['surf', 'toxic'].map(move) };
    expect(isUsefulItem('poisonbarb', toxicSet)).toBe(false);
  });

  it('matches Choice items to an all-attack set of the right category', () => {
    const phys = { types: ['Ground'], stats: calc.statLine(28), moves: ['earthquake', 'stoneedge', 'xscissor'].map(move) };
    const spec = { types: ['Electric'], stats: calc.statLine(135), moves: ['thunderbolt', 'shadowball'].map(move) };
    const setup = { types: ['Ground'], stats: calc.statLine(28), moves: ['earthquake', 'swordsdance'].map(move) };
    expect(isUsefulItem('choiceband', phys)).toBe(true);
    expect(isUsefulItem('choicespecs', phys)).toBe(false);
    expect(isUsefulItem('choicespecs', spec)).toBe(true);
    expect(isUsefulItem('choiceband', spec)).toBe(false);
    expect(isUsefulItem('choicescarf', spec)).toBe(true);
    for (const id of ['choiceband', 'choicespecs', 'choicescarf']) expect(isUsefulItem(id, setup)).toBe(false);
  });

  it('wants two attack types for Expert Belt and a real weakness for a resist berry', () => {
    const mono = { types: ['Water'], stats: null, moves: ['surf', 'hydropump'].map(move) };
    expect(isUsefulItem('expertbelt', mono)).toBe(false);
    expect(isUsefulItem('expertbelt', { ...mono, moves: ['surf', 'icebeam'].map(move) })).toBe(true);
    expect(isUsefulItem('rindoberry', mono)).toBe(true); // Grass vs Water
    expect(isUsefulItem('occaberry', mono)).toBe(false); // Fire vs Water
    expect(isUsefulItem('chilanberry', mono)).toBe(false);
  });

  it('gives Eviolite only to Pokémon that can still evolve, then as the top pick', () => {
    const base = { types: ['Normal'], stats: calc.statLine(113), moves: ['seismictoss', 'softboiled'].map(move) };
    expect(isUsefulItem('eviolite', base)).toBe(false);
    expect(isUsefulItem('eviolite', { ...base, speciesId: 'chansey' })).toBe(true);
    expect(isUsefulItem('eviolite', { ...base, speciesId: 'blissey' })).toBe(false);
    const chansey = { ...base, fullyEvolved: false };
    const picks = Array.from({ length: 30 }, () => pickNpcItem(chansey, new Set()));
    expect(picks).toContain('eviolite');
  });

  it('only picks useful items across many rolled sets (criterion 3)', () => {
    const rng = seededRng('npc-items');
    const pool = MOVE_LIBRARY.filter((m) => m.showdownId);
    const dexIds = [3, 6, 9, 25, 65, 68, 94, 113, 130, 143, 149, 205, 212, 248, 445];
    let itemless = 0;
    let total = 0;
    for (let t = 0; t < 500; t++) {
      const used = new Set<string>();
      for (let i = 0; i < 6; i++) {
        const num = dexIds[Math.floor(rng() * dexIds.length)];
        const moves = Array.from({ length: 4 }, () => pool[Math.floor(rng() * pool.length)]);
        const mon = { types: calcTypes(num), stats: calc.statLine(num), moves };
        const id = pickNpcItem(mon, used, rng);
        total++;
        if (!id) {
          itemless++;
          continue;
        }
        expect(used.has(id)).withContext(id).toBe(false);
        expect(isUsefulItem(id, mon)).withContext(`${id} on #${num}`).toBe(true);
        const e = heldItem(id)!.effect;
        if (e.kind === 'typeBoost' || e.kind === 'gem') {
          const has = moves.some((m) => {
            const md = MOVE_DEX.moves.get(m.showdownId);
            return md.type === e.type && md.category !== 'Status' && md.basePower > 0;
          });
          expect(has).withContext(`${id} without a ${e.type} attack`).toBe(true);
        }
        used.add(id);
      }
    }
    expect(itemless / total).toBeLessThan(0.1);
  });

  it('rejects unknown items', () => {
    expect(ITEMS.length).toBeGreaterThan(0);
    expect(isUsefulItem('nosuchitem', { types: ['Water'], stats: null, moves: [] })).toBe(false);
  });
});

/** Types of a few test species by dex number. */
function calcTypes(num: number): string[] {
  const types: Record<number, string[]> = {
    3: ['Grass', 'Poison'], 6: ['Fire', 'Flying'], 9: ['Water'], 25: ['Electric'], 65: ['Psychic'],
    68: ['Fighting'], 94: ['Ghost', 'Poison'], 113: ['Normal'], 130: ['Water', 'Flying'], 143: ['Normal'],
    149: ['Dragon', 'Flying'], 205: ['Bug', 'Steel'], 212: ['Bug', 'Steel'], 248: ['Rock', 'Dark'], 445: ['Dragon', 'Ground'],
  };
  return types[num];
}
