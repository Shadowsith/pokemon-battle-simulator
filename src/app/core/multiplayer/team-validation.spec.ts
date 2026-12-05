import { validateTeam } from './team-validation';

const legal = async (speciesId: string) =>
  speciesId === 'charizard' ? ['flamethrower', 'tackle'] : ['tackle'];

const mon = (over: Record<string, unknown> = {}) => ({
  speciesNum: 6,
  speciesId: 'charizard',
  name: 'Glurak',
  types: ['Fire', 'Flying'],
  moves: ['flamethrower', 'tackle'],
  item: 'leftovers',
  ...over
});

describe('validateTeam', () => {
  it('accepts a legal team and returns the sanitized copy', async () => {
    const res = await validateTeam([mon(), mon({ speciesNum: 25, speciesId: 'pikachu', name: 'Pikachu', moves: ['tackle'], item: null })], legal);
    expect(res.ok).toBeTrue();
    if (res.ok) {
      expect(res.team.length).toBe(2);
      expect(res.team[0].item).toBe('leftovers');
      expect(res.team[1].item).toBeNull();
    }
  });

  it('rejects non-arrays and empty teams', async () => {
    expect((await validateTeam(null, legal)).ok).toBeFalse();
    expect((await validateTeam([], legal)).ok).toBeFalse();
    expect((await validateTeam('team', legal)).ok).toBeFalse();
  });

  it('rejects more than 6 Pokémon', async () => {
    const res = await validateTeam(Array.from({ length: 7 }, () => mon()), legal);
    expect(res.ok).toBeFalse();
    if (!res.ok) expect(res.reason).toContain('6');
  });

  it('rejects unknown species', async () => {
    const res = await validateTeam([mon({ speciesId: 'notapokemon', speciesNum: 0 })], legal);
    expect(res.ok).toBeFalse();
    if (!res.ok) expect(res.reason).toContain('bekanntes Pokémon');
  });

  it('rejects unknown items', async () => {
    const res = await validateTeam([mon({ item: 'masterball' })], legal);
    expect(res.ok).toBeFalse();
    if (!res.ok) expect(res.reason).toContain('Item');
  });

  it('rejects moves outside the learnset and unknown moves', async () => {
    const illegal = await validateTeam([mon({ moves: ['surf'] })], legal);
    expect(illegal.ok).toBeFalse();
    if (!illegal.ok) expect(illegal.reason).toContain('Lernset');
    const unknown = await validateTeam([mon({ moves: ['notamove'] })], legal);
    expect(unknown.ok).toBeFalse();
    if (!unknown.ok) expect(unknown.reason).toContain('Unbekannte Attacke');
  });

  it('rejects Pokémon without moves', async () => {
    const res = await validateTeam([mon({ moves: [] })], legal);
    expect(res.ok).toBeFalse();
  });

  it('keeps a known nature and rejects an unknown one', async () => {
    const ok = await validateTeam([mon({ nature: 'adamant' })], legal);
    expect(ok.ok).toBeTrue();
    if (ok.ok) expect(ok.team[0].nature).toBe('adamant');

    const missing = await validateTeam([mon({ nature: undefined })], legal);
    expect(missing.ok).toBeTrue();
    if (missing.ok) expect(missing.team[0].nature).toBeUndefined();

    const bad = await validateTeam([mon({ nature: 'adamantt' })], legal);
    expect(bad.ok).toBeFalse();
    if (!bad.ok) expect(bad.reason).toContain('Unbekanntes Wesen');
  });
});
