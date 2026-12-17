/**
 * The online lobby's i18n block must exist in both languages with the same
 * key set (OS-RULES 5). Fetches the served assets, so the check runs against
 * the real files, not a copy.
 */
describe('onlineLobby i18n keys', () => {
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

  it('ships every onlineLobby key in de and en', async () => {
    const [de, en] = await Promise.all([load('de'), load('en')]);
    const deKeys = keyPaths(de['onlineLobby'] as Tree, 'onlineLobby').sort();
    const enKeys = keyPaths(en['onlineLobby'] as Tree, 'onlineLobby').sort();
    expect(deKeys.length).toBeGreaterThan(10);
    expect(enKeys).toEqual(deKeys);
  });

  it('covers the keys the lobby components use', async () => {
    const de = await load('de');
    const paths = new Set(keyPaths(de['onlineLobby'] as Tree, 'onlineLobby'));
    const required = [
      'onlineLobby.title',
      'onlineLobby.guestBadge',
      'onlineLobby.aiModel',
      'onlineLobby.playersTitle',
      'onlineLobby.searchTooltip',
      'onlineLobby.tabs.open',
      'onlineLobby.tabs.running',
      'onlineLobby.narrowTabs.players',
      'onlineLobby.narrowTabs.rooms',
      'onlineLobby.join',
      'onlineLobby.full',
      'onlineLobby.seats',
      'onlineLobby.runningSince',
      'onlineLobby.vs',
      'onlineLobby.and',
      'onlineLobby.random',
      'onlineLobby.createRoom',
      'onlineLobby.joinCode',
      'onlineLobby.create.title',
      'onlineLobby.create.mode',
      'onlineLobby.create.format',
      'onlineLobby.create.visibility',
      'onlineLobby.create.public',
      'onlineLobby.create.private',
      'onlineLobby.create.confirm',
      'onlineLobby.error.noConnection',
      'onlineLobby.error.notFound',
      'onlineLobby.error.full',
      'onlineLobby.error.started',
      'onlineLobby.error.roomLimit',
      'onlineLobby.error.roomFailed',
      'onlineLobby.error.team',
      'onlineLobby.error.teamDetails',
      'onlineLobby.error.busy',
      'onlineLobby.error.unsupportedMode',
      'onlineLobby.error.serverFull',
      'onlineLobby.error.shutdown',
      'onlineLobby.error.searchTimeout',
      'onlineLobby.error.timeout',
      'onlineLobby.error.outdated',
      'onlineLobby.error.generic',
      'onlineLobby.team.checkFailed',
      'onlineLobby.code.title',
      'onlineLobby.code.label',
      'onlineLobby.code.placeholder',
      'onlineLobby.code.invalid',
      'onlineLobby.code.confirm',
      'onlineLobby.queue.title',
      'onlineLobby.queue.mode',
      'onlineLobby.queue.format',
      'onlineLobby.queue.searching',
      'onlineLobby.queue.confirm',
      'onlineLobby.queue.banner',
      'onlineLobby.queue.cancel',
      'onlineLobby.queue.prompt',
      'onlineLobby.queue.keepSearching',
      'onlineLobby.queue.stop',
      'onlineLobby.team.label',
      'onlineLobby.team.problems',
      'onlineLobby.team.none',
      'onlineLobby.profile.name',
      'onlineLobby.profile.nameHint',
      'onlineLobby.profile.avatar',
      'onlineLobby.profile.change',
      'onlineLobby.profile.save',
      'onlineLobby.playerStatus.lobby',
      'onlineLobby.playerStatus.room',
      'onlineLobby.playerStatus.battle',
      'onlineLobby.status.offline',
      'onlineLobby.status.connecting',
      'onlineLobby.status.online',
      'onlineLobby.status.reconnecting',
      'onlineLobby.status.outdated',
      'onlineLobby.roomCreated',
    ];
    const missing = required.filter((key) => !paths.has(key));
    expect(missing).toEqual([]);
  });
});
