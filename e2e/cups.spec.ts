import { test, expect } from '@playwright/test';
import { SEED_TEAM_INIT, beginFight } from './helpers';

/** Cups (docs/cups-concept.md): rules check, team selection, run → battle page. */
test.describe('cups', () => {
  test.beforeEach(async ({ context }) => {
    await context.addInitScript(SEED_TEAM_INIT);
  });

  test('the challenges submenu opens the cups page', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: 'Challenges' }).click();
    await page.getByRole('button', { name: 'Cups' }).click();
    await page.waitForURL('**/cups');
    await expect(page.locator('[data-cup="junior"]')).toBeVisible();
    await expect(page.locator('[data-cup="region-kanto"]')).toBeVisible();
  });

  test('Junior Cup blocks a team of final evolutions', async ({ page }) => {
    await page.goto('/cups');
    await page.locator('[data-cup="junior"]').click();
    await expect(page.locator('.blockers')).toContainText('Charizard');
    await expect(page.getByRole('button', { name: 'Start cup' })).toBeDisabled();
  });

  test('Experts Cup with 1 Pokémon: pick one, fight with only that one', async ({ page }) => {
    await page.goto('/cups');
    await page.locator('[data-cup="experts"]').click();
    // Team size starts at the team's 2 → 1 (the stepper of the shared opponent-rules block).
    await expect(page.locator('app-opponent-rules .cb-count')).toHaveText('2');
    await page.locator('app-opponent-rules .cb-stepper .cb-btn').first().click();
    await page.getByRole('button', { name: 'Start cup' }).click();

    await expect(page.locator('app-cup-team-pick .sheet')).toBeVisible();
    await page.locator('.pick-cell', { hasText: 'Blastoise' }).click();
    await page.getByRole('button', { name: 'Confirm' }).click();

    await expect(page.locator('.member-track .track-row')).toHaveCount(5);
    await page.getByRole('button', { name: 'Start battle' }).click();
    await page.waitForURL('**/battle');
    await beginFight(page);
    await expect(page.locator('.player-sprite')).toHaveCount(1);
    await expect(page.locator('.opponent-sprite')).toHaveCount(1);
  });

  test('Mono Cup blocks a team without a shared type, one Pokémon is fine', async ({ page }) => {
    await page.goto('/cups');
    await page.locator('[data-cup="mono"]').click();
    // Charizard (Fire/Flying) and Blastoise (Water) share no type.
    await expect(page.locator('.blockers')).toContainText('share no type');
    await expect(page.getByRole('button', { name: 'Start cup' })).toBeDisabled();
    await page.locator('app-opponent-rules .cb-stepper .cb-btn').first().click();
    await expect(page.locator('.blockers')).toHaveCount(0);
    await page.getByRole('button', { name: 'Start cup' }).click();
    await expect(page.locator('app-cup-team-pick .sheet')).toBeVisible();
    await page.locator('.pick-cell', { hasText: 'Charizard' }).click();
    await page.getByRole('button', { name: 'Confirm' }).click();
    await expect(page.locator('.member-track .track-row')).toHaveCount(5);
  });

  test('Random Cup rolls the player team too: no selection, straight into the run', async ({ page }) => {
    await page.goto('/cups');
    await page.locator('[data-cup="random"]').click();
    // A rolled team is not bound to the active team's 2 Pokémon.
    await expect(page.locator('app-opponent-rules .cb-count')).toHaveText('6');
    await page.locator('app-opponent-rules .cb-stepper .cb-btn').first().click();
    await expect(page.locator('.blockers')).toHaveCount(0);
    await page.getByRole('button', { name: 'Start cup' }).click();

    await expect(page.locator('app-cup-team-pick')).toHaveCount(0);
    await expect(page.locator('.member-track .track-row')).toHaveCount(5);
    await expect(page.locator('.entry .mon-row img')).toHaveCount(5);
    await page.getByRole('button', { name: 'Start battle' }).click();
    await page.waitForURL('**/battle');
    await beginFight(page);
    await expect(page.locator('.player-sprite')).toHaveCount(1);
  });
});
