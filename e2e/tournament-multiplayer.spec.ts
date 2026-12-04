import { test, expect } from '@playwright/test';
import { SEED_TEAM_INIT, beginFight } from './helpers';

/**
 * Multiplayer tournament between two tabs over BroadcastChannel
 * (docs/tournament-concept.md, part B): the host creates a 4-entrant
 * tournament, both tabs show the same bracket, the guest plays its NPC match
 * as a local battle and forfeits it, and both brackets record the result.
 */
test.describe('multiplayer tournament over BroadcastChannel', () => {
  test.beforeEach(async ({ context }) => {
    await context.addInitScript(SEED_TEAM_INIT);
  });

  test('lobby → shared bracket → guest loses its NPC match → both brackets update', async ({ context }) => {
    const host = await context.newPage();
    const guest = await context.newPage();

    await host.goto('/multiplayer');
    await host.locator('ion-select.mp-mode').click();
    await host.getByRole('radio', { name: 'Tournament' }).click();
    await host.getByRole('button', { name: '4 trainers' }).click();
    await host.getByRole('button', { name: 'Create game' }).click();
    await guest.goto('/multiplayer');
    await guest.getByRole('button', { name: 'Join' }).first().click();
    await expect(guest.locator('.mp-seat')).toHaveCount(2);
    await guest.getByRole('button', { name: 'Ready' }).click();
    await host.getByRole('button', { name: 'Start tournament' }).click();

    // Both tabs show the same bracket: 4 entrants, nothing decided yet (both players are in round one).
    const names = (page: typeof host) => page.locator('.bracket .round.first .slot-name').allTextContents();
    await expect(host.locator('.bracket .round.first .slot')).toHaveCount(4);
    await expect(guest.locator('.bracket .round.first .slot')).toHaveCount(4);
    expect(await names(guest)).toEqual(await names(host));
    await expect(host.locator('.bracket .slot.winner')).toHaveCount(0);

    // The guest fights its NPC match on its own device and gives up.
    await guest.getByRole('button', { name: 'Start fight' }).click();
    await guest.waitForURL('**/battle');
    await beginFight(guest);
    await guest.locator('.action-panel .menu-btn').nth(3).click(); // "Aufgeben"
    await guest.locator('.forfeit-btn').first().click(); // "Ja"
    await expect(guest.locator('.result-headline')).toHaveClass(/loss/);
    await guest.getByRole('button', { name: 'Continue' }).click();
    await guest.waitForURL('**/multiplayer');

    // The guest is out; the host's bracket shows the NPC who beat it, and the host still has its match.
    await expect(guest.locator('.t-panel.loss')).toBeVisible();
    await expect(host.locator('.bracket .slot.winner')).toHaveCount(1);
    await expect(host.getByRole('button', { name: 'Start fight' })).toBeVisible();
  });
});
