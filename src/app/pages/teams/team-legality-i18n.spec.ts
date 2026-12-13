/**
 * The team-legality block W4-B shows next to teams must exist in both
 * languages with the same key set (OS-RULES 5). Fetches the served assets,
 * so the check runs against the real files, not a copy.
 */
describe('teamLegality i18n keys', () => {
  type Tree = Record<string, unknown>;

  async function load(lang: 'de' | 'en'): Promise<Tree> {
    const res = await fetch(`/assets/i18n/${lang}.json`);
    expect(res.ok).withContext(`${lang}.json served`).toBeTrue();
    return (await res.json()) as Tree;
  }

  function keyPaths(tree: Tree, prefix = ''): string[] {
    return Object.entries(tree).flatMap(([key, value]) => {
      const path = prefix ? `${prefix}.${key}` : key;
      return value && typeof value === 'object' ? keyPaths(value as Tree, path) : [path];
    });
  }

  it('ships every teamLegality key in de and en', async () => {
    const [de, en] = await Promise.all([load('de'), load('en')]);
    const deKeys = keyPaths(de['teamLegality'] as Tree, 'teamLegality').sort();
    const enKeys = keyPaths(en['teamLegality'] as Tree, 'teamLegality').sort();
    expect(deKeys.length).toBeGreaterThan(2);
    expect(enKeys).toEqual(deKeys);
  });

  it('covers the keys the teams page and the cup team pick use', async () => {
    const de = await load('de');
    const paths = new Set(keyPaths(de['teamLegality'] as Tree, 'teamLegality'));
    const required = ['teamLegality.illegalBadge', 'teamLegality.illegalTooltip', 'teamLegality.importProblems'];
    expect(required.filter((key) => !paths.has(key))).toEqual([]);
  });
});
