import { test, expect, Page } from '@playwright/test';
import { NO_INTRO_INIT, SEED_TEAM_INIT, beginFight, fieldHp, waitSettled } from './helpers';

/**
 * Controller support (docs/controller-support.md): keyboard keys and a pad
 * map to the same UI actions, so both drive the whole path start screen →
 * battle → fight menu → move without a single mouse click.
 */

/** A controllable standard-mapping pad on `window.__pad`, plugged in by `plugIn()`. */
const FAKE_PAD_INIT = `
  (() => {
    const pad = {
      id: 'E2E Fake Pad', index: 0, mapping: 'standard', connected: true, timestamp: 0,
      buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0, touched: false })),
      axes: [0, 0, 0, 0],
      press(i) { this.buttons[i].pressed = true; this.buttons[i].value = 1; this.buttons[i].touched = true; this.timestamp = performance.now(); },
      release(i) { this.buttons[i].pressed = false; this.buttons[i].value = 0; this.buttons[i].touched = false; this.timestamp = performance.now(); },
    };
    window.__pad = pad;
    navigator.getGamepads = () => [pad, null, null, null];
  })();
`;

const BTN = { a: 0, b: 1, up: 12, down: 13, left: 14, right: 15 } as const;

/** Presses and releases a pad button with >= 2 frames in between, so the poller sees both edges. */
async function tap(page: Page, button: number): Promise<void> {
  await page.evaluate((i) => (window as any).__pad.press(i), button);
  await page.waitForTimeout(100);
  await page.evaluate((i) => (window as any).__pad.release(i), button);
  await page.waitForTimeout(100);
}

async function plugIn(page: Page): Promise<void> {
  await page.evaluate(() => {
    const ev = new Event('gamepadconnected');
    Object.defineProperty(ev, 'gamepad', { value: (window as any).__pad });
    window.dispatchEvent(ev);
  });
}

/** Waits for the player's turn menu (main menu: "Kampf" etc.) with the focus ring on it. */
async function expectMainMenuFocused(page: Page): Promise<void> {
  await expect(page.locator('.action-panel .menu-btn.pad-focused')).toHaveCount(1);
}


/**
 * Plays one full turn (singles or doubles) with `confirm` only: answers whatever
 * question is showing (main menu, move, target) until the field HP changed and a
 * menu is back, or the battle ended. Presses during animations are swallowed by the app.
 */
async function playTurnWithConfirm(page: Page, confirm: () => Promise<void>): Promise<void> {
  const before = await fieldHp(page);
  const menu = page.locator('.action-panel .menu-btn');
  await expect
    .poll(
      async () => {
        if ((await page.locator('.trainer-overlay.result').count()) > 0) return 'done';
        const changed = (await fieldHp(page)) !== before;
        const asking =
          (await page.locator('.target-entry:not(.ally).pad-focused').count()) +
          (await page.locator('.move-btn.pad-focused').count());
        if (changed && (await menu.count()) > 0 && asking === 0) return 'done';
        if (asking > 0 || (!changed && (await page.locator('.action-panel .menu-btn.pad-focused').count()) > 0)) {
          await confirm();
        }
        return 'busy';
      },
      { timeout: 90_000, intervals: [400] }
    )
    .toBe('done');
}

test.describe('controller support', () => {
  test.beforeEach(async ({ context }) => {
    await context.addInitScript(SEED_TEAM_INIT);
  });

  test('keyboard only: start screen to a played turn, mouse click hides the focus ring', async ({ page }) => {
    await page.goto('/');
    const html = page.locator('html');
    await expect(page.getByRole('button', { name: 'Start random battle' })).toBeVisible();
    await expect(html).not.toHaveClass(/pad-nav/);

    // First press only focuses the autofocus element ("Start random battle")...
    await page.keyboard.press('Enter');
    await expect(html).toHaveClass(/pad-nav/);
    await expect(page.locator('.pad-focused')).toHaveCount(1);
    await expect(page).not.toHaveURL(/\/battle/);
    // ...the second one confirms it.
    await page.keyboard.press('Enter');
    await page.waitForURL('**/battle');
    await page.locator('.trainer-overlay.intro').waitFor();

    // Intro: confirm starts the fight.
    await page.keyboard.press('Enter');
    await page.locator('.action-panel .menu-btn').first().waitFor();
    await expectMainMenuFocused(page);

    // Fight menu: a move button holds the ring; Escape goes back to the main menu.
    await page.keyboard.press('Enter');
    await page.locator('.move-btn').first().waitFor();
    await expect(page.locator('.move-btn.pad-focused')).toHaveCount(1);
    await page.keyboard.press('Escape');
    await expect(page.locator('.move-btn')).toHaveCount(0);
    await expect(page.locator('.action-panel .menu-btn').first()).toBeVisible();
    await expectMainMenuFocused(page);

    // Fight again and use the focused move.
    await playTurnWithConfirm(page, () => page.keyboard.press('Enter'));
    // The next turn's menu is back, focused again (or the battle ended).
    await expect(page.locator('.action-panel .menu-btn, .trainer-overlay.result').first()).toBeVisible();
    await expect(html).toHaveClass(/pad-nav/);

    // Touch / mouse input leaves nav mode.
    await page.mouse.click(5, 5);
    await expect(html).not.toHaveClass(/pad-nav/);
  });

  test('fake gamepad: A / D-pad / B drive the same path', async ({ page, context }) => {
    await context.addInitScript(NO_INTRO_INIT);
    await context.addInitScript(FAKE_PAD_INIT);
    await page.goto('/');
    await expect(page.getByRole('button', { name: 'Start random battle' })).toBeVisible();
    await plugIn(page);
    const html = page.locator('html');

    await tap(page, BTN.a); // focuses only
    await expect(html).toHaveClass(/pad-nav/);
    await expect(page).not.toHaveURL(/\/battle/);
    await tap(page, BTN.a); // starts the battle
    await page.waitForURL('**/battle');
    await page.locator('.trainer-overlay.intro').waitFor();

    await tap(page, BTN.a); // "Los!"
    await page.locator('.action-panel .menu-btn').first().waitFor();
    await expectMainMenuFocused(page);

    await tap(page, BTN.a); // fight menu
    await page.locator('.move-btn').first().waitFor();
    await expect(page.locator('.move-btn.pad-focused')).toHaveCount(1);

    // D-pad moves the ring between moves (two moves in the team: one is focused, move away and back).
    const focusedText = async () => page.locator('.move-btn.pad-focused').innerText();
    const first = await focusedText();
    await tap(page, BTN.down);
    await tap(page, BTN.right);
    await expect(page.locator('.move-btn.pad-focused')).toHaveCount(1);
    await tap(page, BTN.up);
    await tap(page, BTN.left);
    await expect(page.locator('.move-btn.pad-focused')).toHaveCount(1);
    expect(await focusedText()).toBe(first);

    await tap(page, BTN.b); // back to main menu
    await expect(page.locator('.move-btn')).toHaveCount(0);
    await expectMainMenuFocused(page);

    await playTurnWithConfirm(page, () => tap(page, BTN.a));
    await expect(page.locator('.action-panel .menu-btn, .trainer-overlay.result').first()).toBeVisible();
    await expect(html).toHaveClass(/pad-nav/);
  });

  test('fake gamepad: input during animations does not open a menu', async ({ page, context }) => {
    await context.addInitScript(NO_INTRO_INIT);
    await context.addInitScript(FAKE_PAD_INIT);
    await page.goto('/');
    await expect(page.getByRole('button', { name: 'Start random battle' })).toBeVisible();
    await plugIn(page);
    await tap(page, BTN.a);
    await expect(page.locator('html')).toHaveClass(/pad-nav/);
    await tap(page, BTN.a);
    await page.waitForURL('**/battle');
    await page.locator('.trainer-overlay.intro').waitFor();
    await tap(page, BTN.a);
    await beginFight(page);
    await expectMainMenuFocused(page);
    await tap(page, BTN.a);
    await page.locator('.move-btn').first().waitFor();
    const before = await fieldHp(page);
    await tap(page, BTN.a);
    // Mash B while the turn plays: it must not break the battle flow.
    for (let i = 0; i < 5; i++) await tap(page, BTN.b);
    await waitSettled(page, before);
    await expect(page.locator('.action-panel .menu-btn, .trainer-overlay.result').first()).toBeVisible();
  });
});
