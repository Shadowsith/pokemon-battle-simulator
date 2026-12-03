import { test, expect } from '@playwright/test';
import { SEED_TEAM_INIT, startRandomBattle, beginFight, pickFirstMove, logLine } from './helpers';

/**
 * Single-player flows (docs/multiplayer-concept.md, verification): every mode
 * must still reach the battle page and play a turn after the engine split.
 */
test.describe('single player flows', () => {
  test.beforeEach(async ({ context }) => {
    await context.addInitScript(SEED_TEAM_INIT);
  });

  test('random battle: intro, menu, one turn runs', async ({ page }) => {
    await startRandomBattle(page);
    await beginFight(page);
    // The field shows the player's and the opponent's active Pokémon (singles or doubles).
    await expect(page.locator('.player-sprite').first()).toBeVisible();
    await expect(page.locator('.opponent-sprite').first()).toBeVisible();

    await pickFirstMove(page);
    // A turn was played: the log says something (send-out / move lines).
    await expect(logLine(page)).not.toBeEmpty();
  });

  test('Top-Vier run in doubles: two player slots on the field', async ({ page }) => {
    await page.goto('/elite-four');
    // Pick the first available region, then doubles, then start the run and its first fight.
    await page.locator('.region-row:not(:has(.region-badge))').first().click();
    await page.getByRole('button', { name: 'Double battle (2 vs 2)' }).click();
    await page.getByRole('button', { name: 'Start challenge' }).click();
    await page.getByRole('button', { name: 'Start fight' }).click();
    await page.waitForURL('**/battle');

    await beginFight(page);
    await expect(page.locator('.field.doubles')).toBeVisible();
    await expect(page.locator('.player-sprite')).toHaveCount(2);
    await expect(page.locator('.opponent-sprite')).toHaveCount(2);
  });

  test('gym challenge (Arenaleiter) reaches the battle page', async ({ page }) => {
    await page.goto('/gym-challenge');
    await page.locator('.region-row:not(:has(.region-badge))').first().click();
    await page.getByRole('button', { name: 'Start challenge' }).click();
    await page.getByRole('button', { name: 'Start fight' }).click();
    await page.waitForURL('**/battle');

    await beginFight(page);
    await expect(page.locator('.player-sprite').first()).toBeVisible();
  });

  test('tournament match reaches the battle page', async ({ page }) => {
    await page.goto('/tournament');
    await page.getByRole('button', { name: 'Start tournament' }).click();
    await page.getByRole('button', { name: 'Start fight' }).click();
    await page.waitForURL('**/battle');

    await beginFight(page);
    await expect(page.locator('.opponent-sprite').first()).toBeVisible();
  });
});
