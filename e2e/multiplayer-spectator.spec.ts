import { test, expect, Page } from '@playwright/test';
import { SEED_TEAM_INIT, pickFirstMove, fieldHp } from './helpers';

/**
 * Spectator e2e (plan spectator-mode.md, verification item 2; criteria 1, 3, 6, 9).
 *
 * Three pages in one browser context share the BroadcastChannel transport (separate
 * contexts would be isolated from each other, like in e2e/multiplayer.spec.ts):
 * H hosts PvP 1 vs 1, G joins, two turns are played; S picks "Watch" on the running
 * session and lands on the battle screen with no move menu, the spectator bar and
 * H's HUD; "Switch side" swaps the trainer names in S's panels; S closes and H + G
 * play one more turn with no result screen and no "connection lost".
 *
 * localStorage is shared per context, so each page loads with its own trainer
 * avatar already set: the avatar label doubles as the player's lobby name.
 */

const HOST_AVATAR = 'red'; // "Red"
const GUEST_AVATAR = 'blue'; // "Blue"
const SPECTATOR_AVATAR = 'green'; // "Green"

/** Load /multiplayer with this page's trainer avatar set before the app boots. */
async function openMultiplayer(page: Page, avatar: string): Promise<void> {
  await page.addInitScript(`localStorage.setItem('pbs.settings.trainerAvatar', '${avatar}');`);
  await page.goto('/multiplayer');
}

/** H hosts PvP 1 vs 1, G joins; G readies up, H starts, both battle pages open. */
async function hostAndJoin(host: Page, guest: Page): Promise<void> {
  await openMultiplayer(host, HOST_AVATAR);
  await host.getByRole('button', { name: 'Create game' }).click();
  await openMultiplayer(guest, GUEST_AVATAR);
  await guest.getByRole('button', { name: 'Join' }).first().click();
  await expect(host.locator('.mp-seat')).toHaveCount(2);
  await expect(guest.locator('.mp-seat')).toHaveCount(2);
  await guest.getByRole('button', { name: 'Ready' }).click();
  await host.getByRole('button', { name: 'Start battle' }).click();
  await host.waitForURL('**/battle');
  await guest.waitForURL('**/battle');
  await beginFightTolerant(host);
  await beginFightTolerant(guest);
}

/** One PvP turn: both players pick their first move; a faint's replacement is answered. */
async function playTurn(a: Page, b: Page): Promise<void> {
  await pickFirstMove(a);
  await pickFirstMove(b);
  // A knocked-out Pokémon asks its trainer for a replacement before the next question.
  await expect
    .poll(
      async () => {
        for (const page of [a, b]) {
          const replacement = page.locator('.party-list .party-entry:not([disabled])').first();
          if (await replacement.isVisible()) {
            await replacement.click().catch(() => undefined);
            return 'switching';
          }
        }
        for (const page of [a, b]) {
          const menu = page.locator('.action-panel .menu-btn').first();
          if ((await menu.isVisible()) && !(await menu.isEnabled())) return 'waiting';
        }
        return 'ready';
      },
      { timeout: 90_000, intervals: [500] }
    )
    .toBe('ready');
}

/** Dismiss the VS intro on a spectator's battle page (unless its timer already did). */
async function beginSpectate(page: Page): Promise<void> {
  const cta = page.locator('.trainer-overlay.intro .trainer-cta');
  const bar = page.locator('app-spectator-bar');
  await cta.or(bar).first().waitFor();
  if (await cta.isVisible()) await cta.click().catch(() => undefined);
  await bar.waitFor();
}

/**
 * Like beginFight(), but poll-based: click the intro CTA whenever it is up and
 * only settle once the fight menu is actually showing (the intro's auto-dismiss
 * timer can race a one-shot check on a loaded machine).
 */
async function beginFightTolerant(page: Page): Promise<void> {
  let n = 0;
  await expect
    .poll(
      async () => {
        n++;
        const cta = page.locator('.trainer-overlay.intro .trainer-cta');
        if (await cta.isVisible()) {
          await cta.click().catch(() => undefined);
          if (n > 60) throw new Error(`[DEBUG-7f3a] stuck intro; menu-btns=${await page.locator('.action-panel .menu-btn').count()} overlays=${await page.locator('.trainer-overlay').count()} url=${page.url()}`);
          return 'intro';
        }
        const menuVisible = await page.locator('.action-panel .menu-btn').first().isVisible();
        if (!menuVisible && n > 60) throw new Error(`[DEBUG-7f3a] stuck none; menu-btns=${await page.locator('.action-panel .menu-btn').count()} move-btns=${await page.locator('.move-btn').count()} party=${await page.locator('.party-list').count()} overlays=${await page.locator('.trainer-overlay').count()} url=${page.url()}`);
        return menuVisible ? 'menu' : 'none';
      },
      { timeout: 180_000, intervals: [500] }
    )
    .toBe('menu');
}

/** The trainer names in a battle page's two side panels (bottom first). */
function panelNames(page: Page) {
  return page.locator('app-trainer-panel .trainer-name');
}

test.describe('multiplayer spectator over BroadcastChannel', () => {
  // Three played turns plus the spectator join/switch exceed the 120 s default.
  test.describe.configure({ timeout: 420_000 });

  test.beforeEach(async ({ context }) => {
    await context.addInitScript(SEED_TEAM_INIT);
  });

  test('S watches mid-battle, switches sides, leaves; H and G play on (criteria 1, 3, 6)', async ({
    context,
  }) => {
    const host = await context.newPage();
    const guest = await context.newPage();
    const spectator = await context.newPage();

    await hostAndJoin(host, guest);
    await playTurn(host, guest);
    await playTurn(host, guest);

    // S picks "Watch" on the running session and lands on the battle screen.
    await openMultiplayer(spectator, SPECTATOR_AVATAR);
    await spectator.getByRole('button', { name: 'Watch' }).first().click();
    await spectator.waitForURL('**/battle');
    await beginSpectate(spectator);

    // No move menu; the spectator bar names the watched pair (host side by default).
    await expect(spectator.locator('.action-panel .menu-btn')).toHaveCount(0);
    await expect(spectator.locator('app-spectator-bar .spectator-label')).toContainText('Red vs Blue');
    await expect(spectator.getByRole('button', { name: 'Switch side' })).toBeVisible();
    await expect(spectator.getByRole('button', { name: 'Leave' })).toBeVisible();

    // S watches the host's side: its HUD HP matches the host's.
    await expect
      .poll(async () => {
        const s = await fieldHp(spectator);
        const h = await fieldHp(host);
        return s === h ? 'in sync' : `spectator ${s} ≠ host ${h}`;
      })
      .toBe('in sync');
    await expect(panelNames(spectator).nth(0)).toHaveText('Red');
    await expect(panelNames(spectator).nth(1)).toHaveText('Blue');

    // "Switch side": the trainer names in S's panels swap.
    await spectator.getByRole('button', { name: 'Switch side' }).click();
    await expect(panelNames(spectator).nth(0)).toHaveText('Blue');
    await expect(panelNames(spectator).nth(1)).toHaveText('Red');
    await expect(spectator.locator('app-spectator-bar .spectator-label')).toContainText('Blue vs Red');

    // S closes; H and G play one more turn: no result screen, no "connection lost".
    await spectator.close();
    await playTurn(host, guest);
    for (const page of [host, guest]) {
      await expect(page.locator('.trainer-overlay.result')).toHaveCount(0);
      await expect(page.locator('.connection-banner')).toHaveCount(0);
      await expect(page.locator('.battle-log')).not.toContainText('was lost');
    }
  });

  test('lobby: H lists S under "Spectators"; S has no ready toggle; the battle starts for S (criterion 9)', async ({
    context,
  }) => {
    const host = await context.newPage();
    const guest = await context.newPage();
    const spectator = await context.newPage();

    await openMultiplayer(host, HOST_AVATAR);
    await host.getByRole('button', { name: 'Create game' }).click();
    await openMultiplayer(guest, GUEST_AVATAR);
    await guest.getByRole('button', { name: 'Join' }).first().click();
    await expect(host.locator('.mp-seat')).toHaveCount(2);

    // S watches from the lobby.
    await openMultiplayer(spectator, SPECTATOR_AVATAR);
    await spectator.getByRole('button', { name: 'Watch' }).first().click();
    await expect(spectator.locator('.mp-note', { hasText: 'You are watching' })).toBeVisible();
    await expect(spectator.getByRole('button', { name: 'Ready', exact: true })).toHaveCount(0);

    // The players' lobbies list S under "Spectators".
    await expect(host.locator('h2', { hasText: 'Spectators' })).toBeVisible();
    await expect(host.locator('.mp-seat', { hasText: 'Green' })).toBeVisible();
    await expect(guest.locator('.mp-seat', { hasText: 'Green' })).toBeVisible();

    // Start and rematch work without S doing anything; S lands on the battle screen.
    await guest.getByRole('button', { name: 'Ready' }).click();
    await host.getByRole('button', { name: 'Start battle' }).click();
    await spectator.waitForURL('**/battle');
    await beginSpectate(spectator);
    await expect(spectator.locator('app-spectator-bar .spectator-label')).toContainText('Red vs Blue');
    await expect(spectator.locator('.action-panel .menu-btn')).toHaveCount(0);
  });
});
