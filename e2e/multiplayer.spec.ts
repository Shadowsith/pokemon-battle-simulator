import { test, expect, Page } from '@playwright/test';
import { SEED_TEAM_INIT, beginFight, pickFirstMove, expectInSync } from './helpers';

/**
 * PvP 1 vs 1 between two tabs over BroadcastChannel (docs/multiplayer-concept.md,
 * verification "Dev E2E"): lobby → battle → both screens show the same HP
 * (mirrored) → the host forfeits while waiting → both devices reach the result screen.
 *
 * Two pages in one browser context share the BroadcastChannel (separate
 * contexts would be isolated from each other).
 */
test.describe('multiplayer pvp over BroadcastChannel', () => {
  test.beforeEach(async ({ context }) => {
    await context.addInitScript(SEED_TEAM_INIT);
  });

  test('lobby → battle → same screen → forfeit → result on both devices', async ({ context }) => {
    const host = await context.newPage();
    const guest = await context.newPage();

    // Host creates the session, the guest discovers and joins it.
    await host.goto('/multiplayer');
    await host.getByRole('button', { name: 'Create game' }).click();
    await guest.goto('/multiplayer');
    await guest.getByRole('button', { name: 'Join' }).first().click();

    // Both devices show the same lobby with two seats.
    await expect(host.locator('.mp-seat')).toHaveCount(2);
    await expect(guest.locator('.mp-seat')).toHaveCount(2);

    // Guest readies up; the host starts the battle.
    await guest.getByRole('button', { name: 'Ready' }).click();
    await host.getByRole('button', { name: 'Start battle' }).click();
    await host.waitForURL('**/battle');
    await guest.waitForURL('**/battle');

    // Dismiss the VS intro on both devices; both get the fight menu.
    await beginFight(host);
    await beginFight(guest);

    // Both screens show the same battle state.
    await expectInSync(host, guest);

    // The host commits a move and then forfeits while waiting for the guest.
    await pickFirstMove(host);
    await host.locator('.action-panel .menu-btn').nth(3).click(); // "Aufgeben"
    await host.locator('.forfeit-btn').first().click(); // "Ja"

    // Both devices end the battle: the host lost, the guest won.
    await expect(host.locator('.trainer-overlay.result')).toBeVisible();
    await expect(guest.locator('.trainer-overlay.result')).toBeVisible();
    await expect(host.locator('.result-headline')).toHaveClass(/loss/);
    await expect(guest.locator('.result-headline')).toHaveClass(/win/);

    // The result screens still show the same HP.
    await expectInSync(host, guest);
  });

  test('result screen: "Back to lobby" brings both devices back to the lobby, a new battle starts from there', async ({ context }) => {
    const host = await context.newPage();
    const guest = await context.newPage();

    await host.goto('/multiplayer');
    await host.getByRole('button', { name: 'Create game' }).click();
    await guest.goto('/multiplayer');
    await guest.getByRole('button', { name: 'Join' }).first().click();
    await guest.getByRole('button', { name: 'Ready' }).click();
    await host.getByRole('button', { name: 'Start battle' }).click();
    await host.waitForURL('**/battle');
    await guest.waitForURL('**/battle');
    await beginFight(host);
    await beginFight(guest);
    await guest.locator('.action-panel .menu-btn').nth(3).click(); // "Aufgeben"
    await guest.locator('.forfeit-btn').first().click(); // "Ja"
    await expect(guest.locator('.trainer-overlay.result')).toBeVisible();
    await expect(host.locator('.trainer-overlay.result')).toBeVisible();

    // The three options of a multiplayer result screen.
    const actions = guest.locator('.trainer-actions ion-button');
    await expect(actions).toHaveText(['Rematch', 'Back to lobby', 'Main menu']);

    // The guest goes back to the lobby; the host follows on its own.
    await guest.getByRole('button', { name: 'Back to lobby' }).click();
    await guest.waitForURL('**/multiplayer');
    await host.waitForURL('**/multiplayer');
    await expect(host.locator('.mp-seat')).toHaveCount(2);
    await expect(guest.locator('.mp-seat')).toHaveCount(2);

    // Ready again: a fresh battle starts.
    await guest.getByRole('button', { name: 'Ready' }).click();
    await host.getByRole('button', { name: 'Start battle' }).click();
    await host.waitForURL('**/battle');
    await guest.waitForURL('**/battle');
    await beginFight(host);
    await beginFight(guest);
    await expectInSync(host, guest);
  });

  test('guest can forfeit through its answer', async ({ context }) => {
    const host = await context.newPage();
    const guest = await context.newPage();

    await host.goto('/multiplayer');
    await host.getByRole('button', { name: 'Create game' }).click();
    await guest.goto('/multiplayer');
    await guest.getByRole('button', { name: 'Join' }).first().click();
    await guest.getByRole('button', { name: 'Ready' }).click();
    await host.getByRole('button', { name: 'Start battle' }).click();
    await host.waitForURL('**/battle');
    await guest.waitForURL('**/battle');

    await beginFight(host);
    await beginFight(guest);
    await expectInSync(host, guest);

    // The guest gives up from its menu; the host wins.
    await guest.locator('.action-panel .menu-btn').nth(3).click(); // "Aufgeben"
    await guest.locator('.forfeit-btn').first().click(); // "Ja"

    await expect(host.locator('.trainer-overlay.result')).toBeVisible();
    await expect(guest.locator('.trainer-overlay.result')).toBeVisible();
    await expect(host.locator('.result-headline')).toHaveClass(/win/);
    await expect(guest.locator('.result-headline')).toHaveClass(/loss/);
  });
});
