import { MOVE_LIBRARY } from '../models/move.model';
import { MODELLED_MOVES, UNMODELLED_MOVES, hasSpecialEffect } from './move-coverage';

describe('move coverage', () => {
  const library = new Set(MOVE_LIBRARY.map((m) => m.showdownId));
  const special = [...library].filter((id) => hasSpecialEffect(id));

  it('lists every move with a special effect as modelled or unmodelled', () => {
    const missing = special.filter((id) => !MODELLED_MOVES.has(id) && !(id in UNMODELLED_MOVES));
    expect(missing).withContext('add these to MODELLED_MOVES (implemented) or UNMODELLED_MOVES').toEqual([]);
  });

  it('never lists a move in both lists', () => {
    expect([...MODELLED_MOVES].filter((id) => id in UNMODELLED_MOVES)).toEqual([]);
  });

  it('only lists library moves that have a special effect', () => {
    const listed = [...MODELLED_MOVES, ...Object.keys(UNMODELLED_MOVES)];
    expect(listed.filter((id) => !library.has(id))).withContext('not in MOVE_LIBRARY').toEqual([]);
    expect(listed.filter((id) => !hasSpecialEffect(id))).withContext('no special effect').toEqual([]);
  });

  it('recognises plain and special moves', () => {
    expect(hasSpecialEffect('tackle')).toBeFalse();
    expect(hasSpecialEffect('thunderbolt')).toBeFalse(); // a plain paralysis secondary
    expect(hasSpecialEffect('wrap')).toBeTrue();
    expect(hasSpecialEffect('yawn')).toBeTrue();
  });
});
