import { test, expect } from '@playwright/test';
import { NO_INTRO_INIT } from './helpers';

/** Minigames (docs/minigames-concept.md): reachable from the main menu without a team, a round reaches the podium. */
test.describe('minigames', () => {
  test.beforeEach(async ({ context }) => {
    await context.addInitScript(NO_INTRO_INIT);
  });

  test('Dynamo: start page → Minigames → full round → podium', async ({ page }) => {
    test.setTimeout(150_000);
    await page.goto('/');
    await page.getByRole('button', { name: 'Minigames' }).click();
    await page.waitForURL('**/minigames');
    await page.locator('.game-card.dynamo').click();
    await page.waitForURL('**/minigames/dynamo');
    await page.getByRole('button', { name: "Let's go!" }).click();
    await expect(page.locator('app-dynamo-view .lane')).toHaveCount(4);

    // Wait for "Go!", then mash Space for a few seconds: the player's charge rises.
    await expect(page.locator('app-minigame-button button')).toBeEnabled({ timeout: 10_000 });
    for (let i = 0; i < 40; i++) {
      await page.keyboard.press('Space');
      await page.waitForTimeout(60);
    }
    const myScore = Number(await page.locator('app-dynamo-view .lane.me .score').textContent());
    expect(myScore).toBeGreaterThan(0);

    await expect(page.locator('app-minigame-podium')).toBeVisible({ timeout: 70_000 });
    await expect(page.locator('app-minigame-podium .step')).toHaveCount(3);
    await expect(page.getByRole('button', { name: 'Play again' })).toBeVisible();
  });

  test('Rockfall: holding Harden hardens the player Pokémon', async ({ page }) => {
    await page.goto('/minigames/harden');
    await page.getByRole('button', { name: "Let's go!" }).click();
    const button = page.locator('app-minigame-button button');
    await expect(button).toBeEnabled({ timeout: 10_000 });
    await page.keyboard.down('Space');
    await expect(page.locator('app-harden-view .lane.me .mon.hard')).toBeVisible();
    await page.keyboard.up('Space');
    await expect(page.locator('app-harden-view .lane.me .mon.hard')).toHaveCount(0);
  });

  test('Counting Parade: the target is announced and taps count up', async ({ page }) => {
    await page.goto('/minigames/stampede');
    await page.getByRole('button', { name: "Let's go!" }).click();
    await expect(page.locator('app-stampede-view .lane')).toHaveCount(4);
    // The target species is announced with sprite and name, and the parade marches.
    await expect(page.locator('app-stampede-view .target .target-text')).toBeVisible({ timeout: 10_000 });
    await expect(page.locator('app-stampede-view .target .target-sprite')).toBeVisible();

    // Wait for "Los!", then tap: every tap counts up, no counting skill needed here.
    const button = page.locator('app-minigame-button button');
    await expect(button).toBeEnabled({ timeout: 10_000 });
    for (let i = 0; i < 20; i++) {
      await page.keyboard.press('Space');
      await page.waitForTimeout(80);
    }
    const myScore = Number(await page.locator('app-stampede-view .lane.me .score').textContent());
    expect(myScore).toBeGreaterThan(0);

    await expect(page.locator('app-stampede-view .reveal')).toBeVisible({ timeout: 70_000 });
    await expect(page.locator('app-minigame-podium')).toBeVisible({ timeout: 10_000 });
  });
});
