import { test, expect, Page } from '@playwright/test';

/**
 * Opening intro (.omc/plans/opening-intro.md). The intro theme is blocked, so the
 * intro runs on the (fake) wall clock, as with autoplay blocked; `page.clock`
 * fast-forwards its 12 s.
 */
const overlay = (page: Page) => page.locator('app-intro .intro');
const startButton = (page: Page) => page.getByRole('button', { name: 'Start random battle' });

async function openIntro(page: Page, path = '/'): Promise<void> {
  await page.route('**/intro_clash.mp3', (route) => route.abort());
  await page.clock.install();
  await page.goto(path);
}

test.describe('opening intro', () => {
  test('plays on a fresh start, shows the logo from 10.5 s and ends by itself at 12 s', async ({ page }) => {
    await openIntro(page);
    await expect(overlay(page)).toBeVisible();
    await expect(overlay(page)).toHaveClass(/beat-iris/);
    await page.clock.runFor(10_600);
    await expect(overlay(page)).toHaveClass(/beat-logo/);
    await expect(page.locator('app-intro .logo')).toBeVisible();
    await page.clock.runFor(2_000);
    await expect(overlay(page)).toHaveCount(0);
    await expect(startButton(page)).toBeVisible();
    await startButton(page).click(); // the start screen is usable
  });

  test('a tap skips it within 400 ms; a reload shows it again', async ({ page }) => {
    await openIntro(page);
    await expect(overlay(page)).toBeVisible();
    await overlay(page).click({ position: { x: 40, y: 40 } });
    await page.clock.runFor(400);
    await expect(overlay(page)).toHaveCount(0);
    await expect(page).toHaveURL(/\/start$/);
    await page.reload();
    await expect(overlay(page)).toBeVisible();
  });

  test('Enter / any key skips it without triggering the start page', async ({ page }) => {
    await openIntro(page);
    await expect(overlay(page)).toBeVisible();
    await page.keyboard.press('Enter');
    await page.clock.runFor(400);
    await expect(overlay(page)).toHaveCount(0);
    await expect(page).toHaveURL(/\/start$/);

    await page.reload();
    await expect(overlay(page)).toBeVisible();
    await page.keyboard.press('x');
    await page.clock.runFor(400);
    await expect(overlay(page)).toHaveCount(0);
  });

  test('"don\'t show again" + skip turns it off; the settings toggle turns it back on', async ({ page }) => {
    await openIntro(page);
    await page.locator('app-intro .dont-show input').check();
    await expect(overlay(page)).toBeVisible(); // ticking it is no skip
    await page.locator('app-intro .skip-btn').click();
    await page.clock.runFor(400);
    await expect(overlay(page)).toHaveCount(0);
    expect(await page.evaluate(() => localStorage.getItem('pbs.settings.showIntro'))).toBe('0');

    await page.reload();
    await expect(startButton(page)).toBeVisible();
    await expect(overlay(page)).toHaveCount(0);

    await page.goto('/settings');
    const toggle = page.getByRole('checkbox', { name: 'Show intro on start' });
    await expect(toggle).not.toBeChecked();
    await toggle.check();
    await page.goto('/');
    await expect(overlay(page)).toBeVisible();
  });

  test('no intro when the app is opened on another route', async ({ page }) => {
    await openIntro(page, '/teams');
    await page.waitForURL('**/teams');
    await page.clock.runFor(500);
    await expect(overlay(page)).toHaveCount(0);
  });

  test('reduced motion: a static picture, then the logo; over after about 3 s', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await openIntro(page);
    await expect(overlay(page)).toHaveClass(/reduced/);
    await expect(overlay(page)).toHaveClass(/beat-flash/);
    await expect(page.locator('app-intro .faceoff')).toBeVisible();
    const animations = await page.evaluate(() =>
      document.getAnimations().filter((a) => (a.effect?.getComputedTiming().activeDuration ?? 0) > 0)
        .map((a) => (a as CSSAnimation).animationName),
    );
    for (const name of ['iris-open', 'shake', 'flash', 'logo-slam']) expect(animations).not.toContain(name);
    await page.clock.runFor(1_600);
    await expect(page.locator('app-intro .logo')).toBeVisible();
    await page.clock.runFor(1_700);
    await expect(overlay(page)).toHaveCount(0);
  });
});
