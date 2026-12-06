import {
  abilityInfo,
  defaultAbility,
  defaultAbilityByDex,
  knownAbilityId,
  speciesAbilities,
  speciesAbilitiesByDex,
} from './ability.model';
import { sanitizeMon } from './team.model';
import { toBattlePokemon } from './battle-pokemon';

describe('ability.model', () => {
  it('lists the selectable slots in Gen 8 order: slot 1, slot 2, hidden (no event "S")', () => {
    expect(speciesAbilities('charizard')).toEqual(['blaze', 'solarpower']);
    expect(speciesAbilities('rattata')).toEqual(['runaway', 'guts', 'hustle']);
    expect(speciesAbilities('pikachu')).toEqual(['static', 'lightningrod']);
    // No Gen 6 species carries an event-only "S" slot into the list.
    for (const id of speciesAbilities('eevee')) expect(['runaway', 'adaptability', 'anticipation']).toContain(id);
    expect(speciesAbilities('missingno-ish')).toEqual([]);
  });

  it('defaults to slot 1, by species id and by dex number', () => {
    expect(defaultAbility('charizard')).toBe('blaze');
    expect(defaultAbility('rattata')).toBe('runaway');
    expect(defaultAbilityByDex(6)).toBe('blaze');
    expect(defaultAbilityByDex(25)).toBe('static');
  });

  it('lists the selectable slots by dex number, matching the species-id list', () => {
    expect(speciesAbilitiesByDex(6)).toEqual(speciesAbilities('charizard'));
    expect(speciesAbilitiesByDex(6)).toEqual(['blaze', 'solarpower']);
    expect(speciesAbilitiesByDex(19)).toEqual(['runaway', 'guts', 'hustle']);
    expect(speciesAbilitiesByDex(0)).toEqual([]);
    expect(speciesAbilitiesByDex(-1)).toEqual([]);
  });

  it('reads name / description from @pkmn/sim', () => {
    expect(abilityInfo('blaze')?.name).toBe('Blaze');
    expect(abilityInfo('intimidate')?.shortDesc).toContain('Attack');
    expect(abilityInfo('notanability')).toBeNull();
  });

  it('knownAbilityId keeps only abilities the species has', () => {
    expect(knownAbilityId('solarpower', 'charizard')).toBe('solarpower');
    expect(knownAbilityId('blaze', 'charizard')).toBe('blaze');
    expect(knownAbilityId('intimidate', 'charizard')).toBeUndefined();
    expect(knownAbilityId('blaze', 'pikachu')).toBeUndefined();
    expect(knownAbilityId(42, 'charizard')).toBeUndefined();
    expect(knownAbilityId(null, 'charizard')).toBeUndefined();
  });

  it('sanitizeMon keeps a valid ability and drops one the species cannot have', () => {
    const base = { speciesNum: 6, speciesId: 'charizard', name: 'Glurak', types: ['Fire'], moves: [] };
    const ok = sanitizeMon({ ...base, ability: 'solarpower' });
    expect(ok?.ability).toBe('solarpower');
    const bad = sanitizeMon({ ...base, ability: 'intimidate' });
    expect(bad?.ability).toBeUndefined();
    const legacy = sanitizeMon(base); // older saves have no ability field
    expect(legacy?.ability).toBeUndefined();
  });

  it('toBattlePokemon fills in the slot-1 default and carries an explicit choice', () => {
    const hp = () => 300;
    const plain = toBattlePokemon({ speciesNum: 6, name: 'Glurak', types: ['Fire'] }, hp);
    expect(plain.ability).toBe('blaze');
    expect(plain.abilityRevealed).toBe(false);
    const hidden = toBattlePokemon(
      { speciesNum: 6, name: 'Glurak', types: ['Fire'], ability: 'solarpower' },
      hp,
    );
    expect(hidden.ability).toBe('solarpower');
  });
});
