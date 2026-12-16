import { test, expect, Page } from '@playwright/test';
import {
  NO_INTRO_INIT,
  SEED_TEAM_INIT,
  beginFight,
  commitFirstMove,
  expectInSync,
  expectLogInSync,
  fieldHp,
  waitSettled
} from './helpers';

/**
 * Online E2E (plan online-server.md W4-D): two (or three) separate browser
 * contexts talk to the dedicated server (playwright.config.ts starts
 * `npm --prefix server run dev` next to `ng serve`), so unlike the
 * BroadcastChannel specs each player owns their own storage and their own
 * WebSocket: A creates a private PvP room, B joins by its code, both play
 * the battle to the end with the first move each turn and see the same HP,
 * the same log line and the result; the random battle queue matches two
 * contexts; a third context sees a public room under "Open rooms" and,
 * once started, under "Running games".
 */

/** The online lobby route behind the "Online" entry of the main menu. */
async function openOnlineLobby(page: Page): Promise<void> {
  await page.goto('/');
  await page.getByRole('button', { name: 'Online', exact: true }).click();
  await page.waitForURL('**/multiplayer/online');
  // The lobby needs the server: wait for the "Connected" status text.
  await expect(page.locator('.ol-head small')).toHaveText('Connected');
}

/** Edit profile: set the display name the lobby and room lists show. */
async function setName(page: Page, name: string): Promise<void> {
  await page.getByRole('button', { name: 'Edit' }).click();
  await page.locator('.ol-profile-edit input').fill(name);
  await page.getByRole('button', { name: 'Apply' }).click();
  await expect(page.locator('.ol-profile-main strong')).toHaveText(name);
}

/** The lobby action buttons ("Random battle" / "Create room" / "Join with code"). */
function lobbyAction(page: Page, label: string) {
  return page.locator('.ol-actions ion-button', { hasText: label });
}

/**
 * Opens the create sheet and creates a room (`visibility` private or public).
 * The seeded team is preselected and strictly validated in the dialog; the
 * confirm button unlocks once the team is legal. Resolves the room code.
 */
async function createRoom(page: Page, visibility: 'private' | 'public'): Promise<string> {
  await lobbyAction(page, 'Create room').click();
  if (visibility === 'private') await page.getByTestId('ol-create-private').click();
  const confirm = page.getByTestId('ol-create-confirm');
  await expect(confirm).toBeEnabled();
  await confirm.click();
  const note = page.getByTestId('ol-room-code');
  await expect(note).toBeVisible();
  const code = ((await note.textContent()) ?? '').match(/[A-Z2-9]{6}/)?.[0];
  expect(code, `room code in "${note}"`).toBeTruthy();
  return code as string;
}

/** Opens the join sheet and joins the room `code` with the seeded team. */
async function joinByCode(page: Page, code: string): Promise<void> {
  await lobbyAction(page, 'Join with code').click();
  await page.locator('.ol-code-input input').fill(code);
  const confirm = page.getByTestId('ol-join-confirm');
  await expect(confirm).toBeEnabled();
  await confirm.click();
}

/** A knocked-out Pokémon asks its trainer for a replacement before the next turn. */
async function answerReplacement(page: Page): Promise<void> {
  const entry = page.locator('.party-list .party-entry:not([disabled])').first();
  if (await entry.isVisible().catch(() => false)) await entry.click().catch(() => undefined);
}

async function resultVisible(page: Page): Promise<boolean> {
  return (await page.locator('.trainer-overlay.result').count()) > 0;
}

/**
 * First move each turn, on both pages, until one side has no Pokémon left.
 * An online turn settles only after both players committed, so the moves are
 * committed first and the settle is awaited afterwards (helpers.commitFirstMove).
 * After every turn both pages must agree on the HP bars and the log line.
 */
async function playToTheEnd(a: Page, b: Page): Promise<void> {
  for (let turn = 0; turn < 80; turn++) {
    if ((await resultVisible(a)) && (await resultVisible(b))) return;
    await answerReplacement(a);
    await answerReplacement(b);
    const beforeA = await fieldHp(a);
    const beforeB = await fieldHp(b);
    await commitFirstMove(a);
    await commitFirstMove(b);
    await waitSettled(a, beforeA);
    await waitSettled(b, beforeB);
    await answerReplacement(a);
    await answerReplacement(b);
    await expectInSync(a, b);
    await expectLogInSync(a, b);
  }
  throw new Error('the battle did not end within 80 turns');
}

test.describe('online battles over the dedicated server', () => {
  test('private room: create, join by code, battle to the end, both see the result', async ({
    browser
  }) => {
    test.setTimeout(420_000);
    const contextA = await browser.newContext();
    const contextB = await browser.newContext();
    await contextA.addInitScript(SEED_TEAM_INIT);
    await contextB.addInitScript(SEED_TEAM_INIT);
    const a = await contextA.newPage();
    const b = await contextB.newPage();

    // A names itself and creates a private PvP singles room.
    await openOnlineLobby(a);
    await setName(a, 'Alice');
    const code = await createRoom(a, 'private');

    // B joins with the code; joining with a team is the online "ready".
    await openOnlineLobby(b);
    await joinByCode(b, code);

    // Both land on the battle page.
    await a.waitForURL('**/battle');
    await b.waitForURL('**/battle');
    await beginFight(a);
    await beginFight(b);

    // First move each turn, until the battle ends; both screens stay in sync.
    await playToTheEnd(a, b);

    // Both see the result — one won, the other lost — and still agree on the HP.
    await expect(a.locator('.trainer-overlay.result')).toBeVisible();
    await expect(b.locator('.trainer-overlay.result')).toBeVisible();
    await expect
      .poll(async () => {
        const [classA, classB] = await Promise.all([
          a.locator('.result-headline').getAttribute('class'),
          b.locator('.result-headline').getAttribute('class')
        ]);
        const aWin = (classA ?? '').includes('win');
        const bLoss = (classB ?? '').includes('loss');
        const aLoss = (classA ?? '').includes('loss');
        const bWin = (classB ?? '').includes('win');
        return (aWin && bLoss) || (aLoss && bWin) ? 'decided' : `${classA} / ${classB}`;
      })
      .toBe('decided');
    await expectInSync(a, b);

    await contextA.close();
    await contextB.close();
  });

  test('random battle: both queue PvP singles, matchFound opens the battle on both', async ({
    browser
  }) => {
    const contextA = await browser.newContext();
    const contextB = await browser.newContext();
    await contextA.addInitScript(SEED_TEAM_INIT);
    await contextB.addInitScript(SEED_TEAM_INIT);
    const a = await contextA.newPage();
    const b = await contextB.newPage();

    // Both enter the random battle queue (defaults: PvP 1 vs 1, singles).
    for (const page of [a, b]) {
      await openOnlineLobby(page);
      await lobbyAction(page, 'Random battle').click();
      const confirm = page.getByTestId('ol-queue-confirm');
      await expect(confirm).toBeEnabled();
      await confirm.click();
    }

    // matchFound → after the countdown the battle page opens on both.
    await a.waitForURL('**/battle');
    await b.waitForURL('**/battle');

    await contextA.close();
    await contextB.close();
  });

  test('a third player sees a public room under open rooms, then under running games', async ({
    browser
  }) => {
    const contextA = await browser.newContext();
    const contextB = await browser.newContext();
    const contextC = await browser.newContext();
    await contextA.addInitScript(SEED_TEAM_INIT);
    await contextB.addInitScript(SEED_TEAM_INIT);
    const a = await contextA.newPage();
    const b = await contextB.newPage();
    const c = await contextC.newPage();

    // A creates a public room; C sees it under "Open rooms".
    await openOnlineLobby(a);
    await setName(a, 'Alice');
    const code = await createRoom(a, 'public');

    await openOnlineLobby(c);
    const openRooms = c.locator('.ol-room-list .ol-room', { hasText: 'Alice' });
    await expect(openRooms).toHaveCount(1);
    await expect(openRooms.getByRole('button', { name: 'Join' })).toBeVisible();

    // B joins by the code and the battle starts: the room moves to
    // "Running games" on C's screen.
    await openOnlineLobby(b);
    await joinByCode(b, code);
    await a.waitForURL('**/battle');
    await b.waitForURL('**/battle');

    await c.getByRole('tab', { name: /Running games/ }).click();
    await expect(c.locator('.ol-room-list .ol-room', { hasText: 'Alice' })).toHaveCount(1);

    await contextA.close();
    await contextB.close();
    await contextC.close();
  });

  test('each player sees their own Pokémon in front and the foe across (teams differ)', async ({ browser }) => {
    // Distinct one-Pokémon teams: with the shared seed team both sides look
    // alike, which hid a server bug that showed one player the battle mirrored.
    const teamInit = (team: object) => `
      localStorage.setItem('pbs.teams', JSON.stringify([{ id: 'e2e', name: 'E2E', pokemon: [${JSON.stringify(team)}] }]));
      localStorage.setItem('pbs.activeTeamId', 'e2e');
      ${NO_INTRO_INIT}
    `;
    const contextA = await browser.newContext();
    const contextB = await browser.newContext();
    await contextA.addInitScript(
      teamInit({ speciesNum: 6, speciesId: 'charizard', name: 'Glurak', types: ['Fire', 'Flying'], moves: ['flamethrower', 'ember'], item: null })
    );
    await contextB.addInitScript(
      teamInit({ speciesNum: 9, speciesId: 'blastoise', name: 'Turtok', types: ['Water'], moves: ['surf', 'watergun'], item: null })
    );
    const a = await contextA.newPage();
    const b = await contextB.newPage();

    await openOnlineLobby(a);
    const code = await createRoom(a, 'private');
    await openOnlineLobby(b);
    await joinByCode(b, code);
    await a.waitForURL('**/battle');
    await b.waitForURL('**/battle');
    await beginFight(a);
    await beginFight(b);

    await expect(a.locator('.player-hud .mon-label')).toHaveText(/Glurak|Charizard/);
    await expect(a.locator('.opponent-hud .mon-label')).toHaveText(/Turtok|Blastoise/);
    await expect(b.locator('.player-hud .mon-label')).toHaveText(/Turtok|Blastoise/);
    await expect(b.locator('.opponent-hud .mon-label')).toHaveText(/Glurak|Charizard/);
    // The fight menu offers the moves of the Pokémon in front.
    const openFight = (page: Page) =>
      expect(async () => {
        await page.locator('.action-panel .menu-btn:not([disabled])').first().click();
        await page.locator('.move-btn').first().waitFor({ timeout: 2000 });
      }).toPass({ timeout: 30_000 });
    await openFight(a);
    await expect(a.locator('.move-btn-name').first()).toHaveText(/Flamethrower|Flammenwurf/);
    await openFight(b);
    await expect(b.locator('.move-btn-name').first()).toHaveText('Surf');

    await contextA.close();
    await contextB.close();
  });

  test('lobby errors show in the UI language', async ({ browser }) => {
    const context = await browser.newContext();
    await context.addInitScript(SEED_TEAM_INIT);
    const page = await context.newPage();
    await openOnlineLobby(page);
    await joinByCode(page, 'ZZZZZZ');
    await expect(page.locator('.ol-error')).toHaveText('Room not found.');
    await context.close();
  });
});
