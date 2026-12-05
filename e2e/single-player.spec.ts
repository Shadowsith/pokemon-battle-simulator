import { test, expect } from '@playwright/test';
import { SEED_TEAM_INIT, startRandomBattle, beginFight, pickFirstMove, waitSettled, logLine } from './helpers';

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

  test('Masters 8 run: Alain first, Rot last, reaches the battle page', async ({ page }) => {
    await page.goto('/masters-eight');
    // Single fixed order: no region picker, the preview lists all eight Masters.
    await expect(page.locator('.region-row')).toHaveCount(0);
    await expect(page.locator('.preview-cell')).toHaveCount(8);
    await expect(page.locator('.preview-cell figcaption').first()).toContainText('Alain');
    await expect(page.locator('.preview-cell figcaption').last()).toContainText('Rot');

    await page.getByRole('button', { name: 'Start challenge' }).click();
    // Run view: the track lists the Masters in knockout order, Rot as the final fight.
    await expect(page.locator('.track-name').first()).toHaveText('Alain');
    await expect(page.locator('.track-name').last()).toHaveText('Rot');
    await page.getByRole('button', { name: 'Start fight' }).click();
    await page.waitForURL('**/battle');

    await beginFight(page);
    await expect(page.locator('.opponent-sprite').first()).toBeVisible();
  });

  test('tournament match reaches the battle page', async ({ page }) => {
    await page.goto('/tournament');
    await page.getByRole('button', { name: 'Start tournament' }).click();
    await page.getByRole('button', { name: 'Start fight' }).click();
    await page.waitForURL('**/battle');

    await beginFight(page);
    await expect(page.locator('.opponent-sprite').first()).toBeVisible();
  });

  test('custom battle with items: use a Hyper Potion from the bag', async ({ page }) => {
    await page.goto('/custom-battle');
    // Player bag preset "Standard" (contains 3 Hyper Potions).
    await page.locator('app-item-rules .cb-segment').first().getByRole('button', { name: 'Standard' }).click();
    await page.getByRole('button', { name: 'Start battle' }).click();
    await page.waitForURL('**/battle');
    await beginFight(page);

    // Play turns until the active Pokémon has taken damage (then the potion is usable).
    const bagBtn = page.getByRole('button', { name: 'BAG' });
    const hyper = page.locator('app-bag-menu .bag-entry', { hasText: 'Hyper Potion' });
    for (let turn = 0; turn < 4; turn++) {
      await expect(bagBtn).toBeEnabled();
      await page.locator('.action-panel .menu-btn').first().click(); // fight menu
      await page.locator('.move-btn:not([disabled])').first().click();
      await waitSettled(page);
      await expect(bagBtn).toBeEnabled();
      await bagBtn.click();
      await page.locator('app-bag-menu .bag-entry').first().waitFor();
      if (!(await hyper.isDisabled())) break;
      await page.locator('app-bag-menu .back-btn').click(); // back to the main menu
    }
    await expect(hyper).toBeEnabled();

    // Picking the item opens the target selection (as in the games): choose the Pokémon to heal.
    await hyper.click();
    const targetEntry = page.locator('.action-panel .party-entry:not([disabled])').first();
    await targetEntry.waitFor();
    await targetEntry.click();

    // The foe may have KO'd the healed Pokémon — then a forced replacement comes before the next menu.
    const replacement = page.locator('.action-panel .party-entry:not([disabled])').first();
    const outcome = await Promise.race([
      expect
        .poll(async () => replacement.count(), { timeout: 20_000 })
        .toBeGreaterThan(0)
        .then(() => 'replace' as const),
      expect(bagBtn).toBeEnabled().then(() => 'menu' as const),
    ]);
    if (outcome === 'replace') {
      await replacement.click();
      await expect(bagBtn).toBeEnabled();
    }

    // The bag shows one Hyper Potion less (3 → 2 in the Standard preset).
    await bagBtn.click();
    await expect(page.locator('app-bag-menu .bag-entry', { hasText: 'Hyper Potion' })).toContainText('×2');
  });
});
