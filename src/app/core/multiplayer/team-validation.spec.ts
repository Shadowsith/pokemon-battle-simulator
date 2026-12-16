import type { CupDex } from '../cups/cup-ruleset';
import { LegendaryCup } from '../cups/rulesets/legendary-cup';
import { tableDexSource } from './dex-source';
import { TeamValidation, validateTeam } from './team-validation';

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

/** The rejection reason of a result that the test asserts to be a failure. */
function reason(res: TeamValidation): string {
  expect(res.ok).toBeFalse();
  return res.ok ? '' : res.reason;
}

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

  it('reports the single problem with its team index', async () => {
    const res = await validateTeam([mon(), mon({ item: 'masterball' })], legal);
    expect(res.ok).toBeFalse();
    if (!res.ok) expect(res.problems).toEqual([{ index: 1, reason: 'Unbekanntes Item bei Glurak.' }]);
  });
});

describe('validateTeam strict', () => {
  // The real team-builder learnset table (public/assets/data/learnsets-gen6.json,
  // served to the Karma run by the test builder's assets option).
  let learnsets: Record<string, string[]> = {};
  const dex = () => tableDexSource(learnsets);
  const strict = (team: unknown, over: Record<string, unknown> = {}) =>
    validateTeam(team, { strict: true, dex: dex(), ...over });

  beforeAll(async () => {
    const res = await fetch('/assets/data/learnsets-gen6.json');
    learnsets = await res.json();
  });

  /** A strict-legal Glurak: both moves are in the builder's learnset table. */
  const glurak = (over: Record<string, unknown> = {}) =>
    mon({ moves: ['flamethrower', 'airslash'], ...over });
  const pummeluff = (over: Record<string, unknown> = {}) =>
    mon({
      speciesNum: 39,
      speciesId: 'jigglypuff',
      name: 'Pummeluff',
      types: ['Normal', 'Fairy'],
      moves: ['sing', 'wish'], // 'wish' only comes from the pre-evolution Igglybuff
      item: null,
      ability: 'cutecharm',
      ...over
    });
  const farbeagle = mon({
    speciesNum: 235,
    speciesId: 'smeargle',
    name: 'Farbeagle',
    types: ['Normal'],
    moves: ['surf', 'spore'], // Sketch: any move of the builder's pool
    item: null,
    ability: 'owntempo'
  });

  it('accepts a team-builder-legal team: pre-evolution move, Sketch user, ignored level / EV / IV / stat fields', async () => {
    const res = await strict([
      { ...glurak(), level: 47, evs: { atk: 252 }, ivs: { atk: 31 }, hp: 324, pp: [15, 35] },
      pummeluff(),
      farbeagle
    ]);
    expect(res.ok).toBeTrue();
    if (res.ok) {
      expect(res.team.map((m) => m.speciesId)).toEqual(['charizard', 'jigglypuff', 'smeargle']);
      expect(res.team[0].moves).toEqual(['flamethrower', 'airslash']);
      expect(res.team[1].moves).toEqual(['sing', 'wish']);
      expect(res.team[2].moves).toEqual(['surf', 'spore']);
      expect(res.team[1].ability).toBe('cutecharm');
      expect(res.team[2].ability).toBe('owntempo');
      expect('level' in res.team[0]).toBeFalse();
    }
  });

  it('rejects non-arrays, empty teams and oversize teams with the exact reason', async () => {
    expect(reason(await strict(null))).toBe('Kein Team empfangen.');
    expect(reason(await strict([]))).toBe('Das Team braucht mindestens 1 Pokémon.');
    expect(reason(await strict(Array.from({ length: 7 }, () => glurak())))).toBe('Maximal 6 Pokémon pro Team.');
    expect(reason(await strict(Array.from({ length: 4 }, () => glurak()), { maxSize: 3 }))).toBe('Maximal 3 Pokémon pro Team.');
  });

  it('rejects unusable entries', async () => {
    const res = await strict([{ speciesNum: 6, moves: ['flamethrower'] }]);
    expect(res.ok).toBeFalse();
    if (!res.ok) {
      expect(res.reason).toBe('Ein Pokémon im Team ist ungültig.');
      expect(res.problems).toEqual([
        { index: 0, reason: 'Ein Pokémon im Team ist ungültig.', key: 'multiplayer.validation.invalidMon' }
      ]);
    }
  });

  it('rejects an unknown species', async () => {
    expect(reason(await strict([mon({ speciesId: 'notapokemon', speciesNum: 0, moves: ['flamethrower'] })]))).toBe('Glurak ist kein bekanntes Pokémon.');
  });

  it('rejects a forme outside the team-builder scope', async () => {
    expect(reason(await strict([mon({ speciesId: 'charizardmegax', speciesNum: 6, moves: ['flamethrower'] })]))).toBe('Glurak ist im Team-Bau nicht verfügbar.');
  });

  it('rejects a dex number that does not match the species', async () => {
    expect(reason(await strict([glurak({ speciesNum: 25 })]))).toBe('Pikachu: Pokédex-Nummer und Art passen nicht zusammen.');
  });

  it('rejects 0, more than 4 and duplicate moves with the exact reason', async () => {
    expect(reason(await strict([glurak({ moves: [] })]))).toBe('Glurak hat keine Attacken.');
    expect(reason(await strict([glurak({ moves: ['flamethrower', 'airslash', 'acrobatics', 'ancientpower', 'attract'] })]))).toBe('Glurak hat mehr als 4 Attacken.');
    expect(reason(await strict([glurak({ moves: ['flamethrower', 'flamethrower'] })]))).toBe('Glurak hat Flammenwurf doppelt.');
    expect(reason(await strict([glurak({ moves: ['flamethrower', 42] })]))).toBe('Glurak hat eine ungültige Attacke.');
  });

  it('rejects unknown moves and moves outside the learnset with German names', async () => {
    expect(reason(await strict([glurak({ moves: ['flamethrower', 'notamove'] })]))).toBe('Unbekannte Attacke: notamove.');
    expect(reason(await strict([glurak({ moves: ['flamethrower', 'surf'] })]))).toBe('Glurak kann Surfer nicht erlernen.');
    expect(reason(await strict([glurak({ moves: ['flamethrower', 'tackle'] })]))).toBe('Glurak kann Tackle nicht erlernen.');
  });

  it('rejects an ability the species cannot have (instead of replacing it)', async () => {
    expect(reason(await strict([pummeluff({ ability: 'intimidate' })]))).toBe('Pummeluff kann die Fähigkeit Bedroher nicht haben.');
  });

  it('rejects unknown items and natures', async () => {
    expect(reason(await strict([glurak({ item: 'masterball' })]))).toBe('Unbekanntes Item bei Glurak.');
    expect(reason(await strict([glurak({ nature: 'adamantt' })]))).toBe('Unbekanntes Wesen bei Glurak.');
  });

  it('rejects over-long names and names with control characters', async () => {
    expect(reason(await strict([glurak({ name: 'Ein sehr langer Spitzname' })]))).toBe('Glurak: Der Name ist zu lang.');
    expect(reason(await strict([glurak({ name: 'Glu\u0000rak' })]))).toBe('Glurak: Der Name enthält unzulässige Zeichen.');
  });

  it('collects every problem and reports the first as reason', async () => {
    const res = await strict([glurak({ moves: ['flamethrower', 'surf'] }), pummeluff({ nature: 'adamantt' })]);
    expect(res.ok).toBeFalse();
    if (!res.ok) {
      expect(res.reason).toBe('Glurak kann Surfer nicht erlernen.');
      expect(res.problems).toEqual([
        {
          index: 0,
          reason: 'Glurak kann Surfer nicht erlernen.',
          key: 'multiplayer.validation.notLearnable',
          params: { name: 'Glurak', moveId: 'surf' }
        },
        {
          index: 1,
          reason: 'Unbekanntes Wesen bei Pummeluff.',
          key: 'multiplayer.validation.unknownNature',
          params: { name: 'Pummeluff' }
        }
      ]);
    }
  });

  it('applies an optional cup ruleset to an otherwise legal team', async () => {
    const cupDex: CupDex = {
      species: (num) =>
        num === 6
          ? { num, id: 'charizard', name: 'Glurak', types: ['Fire', 'Flying'], legendary: false }
          : { num, id: '', name: '', types: [], legendary: true },
      naturalMoves: () => new Set()
    };
    const legendary = new LegendaryCup();

    const bad = await strict([glurak(), glurak()], { cup: legendary, cupDex });
    expect(bad.ok).toBeFalse();
    if (!bad.ok) {
      expect(bad.reason).toBe('Glurak ist nicht legendär.');
      expect(bad.problems.map((p) => p.reason)).toEqual([
        'Glurak ist nicht legendär.',
        'Glurak ist nicht legendär.',
        'Glurak ist doppelt im Team.'
      ]);
      expect(bad.problems.every((p) => p.index === -1)).toBeTrue();
    }

    const mewtwo = mon({ speciesNum: 150, speciesId: 'mewtwo', name: 'Mewtu', types: ['Psychic'], moves: ['psychic', 'icebeam'], item: null, ability: 'pressure' });
    const articuno = mon({ speciesNum: 144, speciesId: 'articuno', name: 'Arktos', types: ['Ice', 'Flying'], moves: ['icebeam', 'blizzard'], item: null, ability: 'pressure' });
    const good = await strict([mewtwo, articuno], { cup: legendary, cupDex });
    expect(good.ok).toBeTrue();
  });

  it('keeps the lenient call shape working (second argument = legalMoves)', async () => {
    const res = await validateTeam([mon({ moves: ['surf'] })], legal);
    expect(res.ok).toBeFalse();
    if (!res.ok) expect(res.reason).toContain('Lernset');
  });
});
