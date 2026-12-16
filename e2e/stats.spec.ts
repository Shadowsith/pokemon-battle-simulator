import { test, expect } from '@playwright/test';
import { SEED_TEAM_INIT, startRandomBattle, beginFight, pickFirstMove } from './helpers';

/** Statistiken: a played battle shows up on the statistics page (stored locally). */
test.describe('battle statistics', () => {
  test.beforeEach(async ({ context }) => {
    await context.addInitScript(SEED_TEAM_INIT);
  });

  test('empty at first, then a forfeited battle counts as an NPC loss with its Pokémon', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: 'Statistics' }).click();
    await page.waitForURL('**/stats');
    await expect(page.getByTestId('stats-empty')).toBeVisible();

    await startRandomBattle(page);
    await beginFight(page);
    await pickFirstMove(page);
    await page.locator('.action-panel .menu-btn').nth(3).click(); // "Aufgeben"
    await page.locator('.forfeit-btn').first().click(); // "Ja"
    await expect(page.locator('.trainer-overlay.result')).toBeVisible();

    await page.goto('/stats');
    await expect(page.getByTestId('stats-total')).toHaveText('1');
    await expect(page.getByText('0 won · 1 lost')).toHaveCount(2); // total + NPC tiles
    await expect(page.getByRole('heading', { name: 'Most popular Pokémon' })).toBeVisible();
    await page.getByRole('button', { name: 'Efficiency' }).click();
    await expect(page.getByText('How often a team, Pokémon, type or move dealt damage to an opponent.')).toBeVisible();

    // Per team: the E2E team is listed in the scope picker.
    await page.locator('#stats-scope').selectOption({ label: 'E2E' });
    await expect(page.getByTestId('stats-total')).toHaveText('1');
  });
});
