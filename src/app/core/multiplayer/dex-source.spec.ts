import { tableDexSource } from './dex-source';

describe('tableDexSource', () => {
  it('returns the table entry for a known species', () => {
    const dex = tableDexSource({ charizard: ['flamethrower', 'airslash'], pikachu: ['thunderbolt'] });
    expect(dex.learnset('charizard')).toEqual(['flamethrower', 'airslash']);
    expect(dex.learnset('pikachu')).toEqual(['thunderbolt']);
  });

  it('returns an empty list for an unknown species', () => {
    const dex = tableDexSource({ charizard: ['flamethrower'] });
    expect(dex.learnset('missingno')).toEqual([]);
  });

  it('ignores properties inherited through the prototype chain', () => {
    const table: Record<string, readonly string[]> = Object.create({ blastoise: ['surf'] });
    table['charizard'] = ['flamethrower'];
    const dex = tableDexSource(table);
    expect(dex.learnset('blastoise')).toEqual([]);
    expect(dex.learnset('charizard')).toEqual(['flamethrower']);
  });
});
