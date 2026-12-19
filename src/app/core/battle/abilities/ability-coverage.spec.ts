import { Dex } from '@pkmn/sim';
import { MODELLED_ABILITIES, UNMODELLED_ABILITIES } from './ability-coverage';

/** Every ability a Gen 1-6 species (base forme, slots 1 / 2 / hidden) can run - the app's pool. */
function reachableAbilities(): Set<string> {
  const dex = Dex.forGen(6);
  const out = new Set<string>();
  const seen = new Set<number>();
  for (const s of dex.species.all()) {
    if (s.num <= 0 || s.gen > 6 || s.forme || s.isNonstandard || seen.has(s.num)) continue;
    seen.add(s.num);
    for (const slot of ['0', '1', 'H'] as const) {
      const name = s.abilities[slot];
      if (name) out.add(dex.abilities.get(name).id);
    }
  }
  return out;
}

describe('ability coverage', () => {
  const reachable = reachableAbilities();
  const listed = [...MODELLED_ABILITIES, ...Object.keys(UNMODELLED_ABILITIES)];

  it('lists every reachable ability as modelled or unmodelled', () => {
    const missing = [...reachable].filter((id) => !MODELLED_ABILITIES.has(id) && !(id in UNMODELLED_ABILITIES));
    expect(missing).withContext('add these to MODELLED_ABILITIES (implemented) or UNMODELLED_ABILITIES').toEqual([]);
  });

  it('never lists an ability in both lists', () => {
    expect([...MODELLED_ABILITIES].filter((id) => id in UNMODELLED_ABILITIES)).toEqual([]);
  });

  it('only lists abilities the species pool can run', () => {
    expect(listed.filter((id) => !reachable.has(id))).withContext('not reachable').toEqual([]);
  });

  it('covers the pool: about 186 abilities, almost all modelled', () => {
    expect(reachable.size).toBe(listed.length);
    expect(Object.keys(UNMODELLED_ABILITIES).length).toBeLessThan(15);
  });
});
