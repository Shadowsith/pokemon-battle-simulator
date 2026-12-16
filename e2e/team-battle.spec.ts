import { test, expect, Page } from '@playwright/test';
import { SEED_TEAM_INIT, beginFight, commitFirstMove, expectInSync } from './helpers';

/**
 * PvP 2 vs 2 between four tabs over BroadcastChannel (docs/multiplayer-concept.md,
 * phase 6): the host and the first guest form team 1, the next two guests team 2.
 * Every player commands only their own position; partners see the same field,
 * the other team sees it mirrored; a forfeit ends the battle for the whole team.
 */
test.describe('multiplayer 2 vs 2 over BroadcastChannel', () => {
  test.beforeEach(async ({ context }) => {
    await context.addInitScript(SEED_TEAM_INIT);
  });

  async function menuReady(page: Page): Promise<void> {
    await expect(page.locator('.action-panel .menu-btn').first()).toBeEnabled({ timeout: 60_000 });
  }

  test('lobby → four players → each commands one position → forfeit → team 2 wins', async ({ context }) => {
    const host = await context.newPage();
    await host.goto('/multiplayer');
    await host.locator('ion-select.mp-mode').click();
    await host.getByRole('radio', { name: 'PvP 2 vs 2' }).click();
    await host.getByRole('button', { name: 'Create game' }).click();

    const guests: Page[] = [];
    for (let i = 0; i < 3; i++) {
      const guest = await context.newPage();
      await guest.goto('/multiplayer');
      await guest.getByRole('button', { name: 'Join' }).first().click();
      await expect(guest.locator('.mp-seat')).toHaveCount(i + 2);
      guests.push(guest);
    }
    await expect(host.locator('.mp-team-tag')).toHaveText(['Team 1', 'Team 1', 'Team 2', 'Team 2']);
    const start = host.getByRole('button', { name: 'Start battle' });
    await guests[0].getByRole('button', { name: 'Ready' }).click();
    await guests[1].getByRole('button', { name: 'Ready' }).click();
    await expect(start).toBeDisabled(); // three of four ready
    await guests[2].getByRole('button', { name: 'Ready' }).click();
    await start.click();

    const all = [host, ...guests];
    for (const page of all) await page.waitForURL('**/battle');
    for (const page of all) await beginFight(page);
    for (const page of all) {
      await expect(page.locator('.field.doubles')).toBeVisible();
      await expect(page.locator('.player-sprite')).toHaveCount(2);
      await expect(page.locator('.opponent-sprite')).toHaveCount(2);
    }
    // Partners see the same field, the other team mirrored.
    await expectInSync(host, guests[0], false);
    await expectInSync(host, guests[1], true);
    await expectInSync(guests[1], guests[2], false);

    // Each player decides for their own Pokémon; the turn plays once all four did.
    for (const page of all) await menuReady(page);
    for (const page of all) await commitFirstMove(page);
    await expect
      .poll(
        async () => {
          for (const page of all) {
            const pick = page.locator('.party-list .party-entry:not([disabled])').first();
            if (await pick.isVisible()) await pick.click().catch(() => undefined);
          }
          const menu = guests[2].locator('.action-panel .menu-btn').first();
          return (await menu.isVisible()) && (await menu.isEnabled()) ? 'ready' : 'playing';
        },
        { timeout: 90_000, intervals: [500] },
      )
      .toBe('ready');
    await expectInSync(host, guests[1], true);

    // The host's partner gives up for team 1: team 1 loses, team 2 wins.
    await menuReady(guests[0]);
    await guests[0].locator('.action-panel .menu-btn').nth(3).click(); // "Aufgeben"
    await guests[0].locator('.forfeit-btn').first().click(); // "Ja"
    for (const page of [host, guests[0]]) await expect(page.locator('.result-headline')).toHaveClass(/loss/);
    for (const page of [guests[1], guests[2]]) await expect(page.locator('.result-headline')).toHaveClass(/win/);
  });
});
