import { test, expect, Page } from '@playwright/test';
import { SEED_TEAM_INIT, beginFight, expectInSync, pickFirstMove } from './helpers';

/**
 * Coop vs NPC between two tabs over BroadcastChannel (docs/multiplayer-concept.md,
 * phase 5): the host picks the coop mode, both players fight a doubles battle
 * on the same side, each commanding their own position; both screens show the
 * same field (unmirrored); a forfeit ends it as a loss for both.
 */
test.describe('multiplayer coop over BroadcastChannel', () => {
  test.beforeEach(async ({ context }) => {
    await context.addInitScript(SEED_TEAM_INIT);
  });

  /** The fight menu is open for a decision (not waiting for the other device). */
  async function menuReady(page: Page): Promise<void> {
    await expect(page.locator('.action-panel .menu-btn').first()).toBeEnabled({ timeout: 60_000 });
  }

  /**
   * After the commands: play the turn out. A knocked-out Pokémon is replaced
   * by its own trainer (each device answers its own replacement question)
   * until the guest is asked for its next command.
   */
  async function settleTurn(host: Page, guest: Page): Promise<void> {
    await expect
      .poll(
        async () => {
          for (const page of [host, guest]) {
            const pick = page.locator('.party-list .party-entry:not([disabled])').first();
            if (await pick.isVisible()) await pick.click().catch(() => undefined);
          }
          const menu = guest.locator('.action-panel .menu-btn').first();
          return (await menu.isVisible()) && (await menu.isEnabled()) ? 'ready' : 'playing';
        },
        { timeout: 90_000, intervals: [500] },
      )
      .toBe('ready');
  }

  test('lobby → coop doubles → each commands one position → forfeit → both lose', async ({ context }) => {
    const host = await context.newPage();
    const guest = await context.newPage();

    await host.goto('/multiplayer');
    await host.locator('ion-select.mp-mode').click();
    await host.getByRole('radio', { name: 'Coop vs NPC' }).click();
    await host.getByRole('button', { name: 'Create game' }).click();
    await guest.goto('/multiplayer');
    await guest.getByRole('button', { name: 'Join' }).first().click();
    await expect(guest.locator('.mp-seat')).toHaveCount(2);
    await guest.getByRole('button', { name: 'Ready' }).click();
    await host.getByRole('button', { name: 'Start battle' }).click();
    await host.waitForURL('**/battle');
    await guest.waitForURL('**/battle');

    await beginFight(host);
    await beginFight(guest);

    // Doubles with the two players side by side, against the NPC's pair.
    for (const page of [host, guest]) {
      await expect(page.locator('.field.doubles')).toBeVisible();
      await expect(page.locator('.player-sprite')).toHaveCount(2);
      await expect(page.locator('.opponent-sprite')).toHaveCount(2);
    }
    await expectInSync(host, guest, false);

    // Each device decides for its own Pokémon only; then the turn plays on both screens.
    await menuReady(host);
    await menuReady(guest);
    await pickFirstMove(host);
    await pickFirstMove(guest);
    await settleTurn(host, guest); // the next turn's question: the first turn is over
    await expectInSync(host, guest, false);

    // The guest gives up for the team: both lose.
    await guest.locator('.action-panel .menu-btn').nth(3).click(); // "Aufgeben"
    await guest.locator('.forfeit-btn').first().click(); // "Ja"
    await expect(host.locator('.trainer-overlay.result')).toBeVisible();
    await expect(guest.locator('.trainer-overlay.result')).toBeVisible();
    await expect(host.locator('.result-headline')).toHaveClass(/loss/);
    await expect(guest.locator('.result-headline')).toHaveClass(/loss/);
  });

  test('coop run: the first gym leader in doubles; a loss ends the run (no "Weiter")', async ({ context }) => {
    const host = await context.newPage();
    const guest = await context.newPage();

    await host.goto('/multiplayer');
    await host.locator('ion-select.mp-mode').click();
    await host.getByRole('radio', { name: 'Coop challenge' }).click();
    await host.locator('ion-select.mp-challenge').click();
    await host.getByRole('radio', { name: 'Gym leaders' }).click();
    await host.getByRole('button', { name: 'Create game' }).click();
    await guest.goto('/multiplayer');
    await guest.getByRole('button', { name: 'Join' }).first().click();
    await expect(guest.locator('.mp-note').filter({ hasText: 'Gym leaders · Kanto' })).toBeVisible();
    await guest.getByRole('button', { name: 'Ready' }).click();
    await host.getByRole('button', { name: 'Start battle' }).click();
    await host.waitForURL('**/battle');
    await guest.waitForURL('**/battle');

    // Both see the same authored trainer (Kanto's first gym leader) on the intro.
    for (const page of [host, guest]) await expect(page.locator('.trainer-overlay.intro')).toContainText('Rocko');
    await beginFight(host);
    await beginFight(guest);
    await expect(guest.locator('.field.doubles')).toBeVisible();
    await expectInSync(host, guest, false);

    await menuReady(host);
    await host.locator('.action-panel .menu-btn').nth(3).click(); // "Aufgeben"
    await host.locator('.forfeit-btn').first().click(); // "Ja"
    for (const page of [host, guest]) {
      await expect(page.locator('.result-headline')).toHaveClass(/loss/);
      await expect(page.locator('.run-result')).toContainText('The challenge is over (fight 1 of');
      await expect(page.getByRole('button', { name: 'Continue' })).toHaveCount(0);
    }
  });
});
