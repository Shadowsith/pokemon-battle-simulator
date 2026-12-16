import { teamProblemText } from './team-problem-text';

/** A tiny translator over a fixed table, filling `{{param}}` like ngx-translate. */
function translator(table: Record<string, string>) {
  return (key: string, params?: Record<string, unknown>): string => {
    const template = table[key];
    if (template === undefined) return key;
    return template.replace(/\{\{(\w+)\}\}/g, (_, name: string) => String(params?.[name] ?? ''));
  };
}

describe('teamProblemText', () => {
  const en = translator({
    'multiplayer.validation.notLearnable': "{{move}} is not in {{name}}'s learnset.",
    'multiplayer.validation.badAbility': '{{name}} cannot have the ability {{ability}}.',
    'multiplayer.validation.unknownSpecies': '{{id}} is not a known Pokémon.',
    'multiplayer.validation.maxTeam': 'At most {{max}} Pokémon per team.',
    'cups.issue.notLegendary': '{{name}} is not legendary.',
  });

  it('names the move in the viewer language', () => {
    const text = teamProblemText(
      {
        index: 0,
        reason: 'Glurak kann Surfer nicht erlernen.',
        key: 'multiplayer.validation.notLearnable',
        params: { name: 'Glurak', moveId: 'surf' },
      },
      'en',
      en,
    );
    expect(text).toBe("Surf is not in Glurak's learnset.");
  });

  it('names abilities and cup species per language', () => {
    expect(
      teamProblemText(
        { index: 0, reason: '…', key: 'multiplayer.validation.badAbility', params: { name: 'Glurak', abilityId: 'levitate' } },
        'en',
        en,
      ),
    ).toBe('Glurak cannot have the ability Levitate.');
    expect(teamProblemText({ index: -1, reason: '…', key: 'cups.issue.notLegendary', params: { speciesNum: 6 } }, 'en', en)).toBe(
      'Charizard is not legendary.',
    );
  });

  it('fills the id and max params', () => {
    expect(
      teamProblemText({ index: 0, reason: '…', key: 'multiplayer.validation.unknownSpecies', params: { name: 'Foo' } }, 'en', en),
    ).toBe('Foo is not a known Pokémon.');
    expect(teamProblemText({ index: -1, reason: '…', key: 'multiplayer.validation.maxTeam', params: { max: 6 } }, 'en', en)).toBe(
      'At most 6 Pokémon per team.',
    );
  });

  it('keeps the German sentence without a key or with an unknown key', () => {
    expect(teamProblemText({ index: 0, reason: 'Unbekanntes Item bei Glurak.' }, 'en', en)).toBe('Unbekanntes Item bei Glurak.');
    expect(teamProblemText({ index: 0, reason: 'Satz.', key: 'missing.key' }, 'en', en)).toBe('Satz.');
  });
});
