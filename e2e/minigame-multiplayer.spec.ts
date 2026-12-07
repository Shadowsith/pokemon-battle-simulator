import { test, expect, Page } from '@playwright/test';

/**
 * Minigames in local multiplayer (docs/minigames-concept.md, section 7):
 * two tabs over BroadcastChannel — the host picks the minigame mode, both
 * seats pick their Pokémon in the lobby, the round runs on the host's play
 * page and streams to the guest; the guest's taps score on both screens and
 * both reach the podium. A rematch needs both seats to confirm.
 */
test.describe('multiplayer minigame over BroadcastChannel', () => {
  /** Host a minigame session (game: Dynamo) and join from the guest. */
  async function openLobby(host: Page, guest: Page): Promise<void> {
    await host.goto('/multiplayer');
    await host.locator('ion-select.mp-mode').click();
    await host.getByRole('radio', { name: 'Minigame' }).click();
    await host.getByRole('button', { name: 'Create game' }).click();
    await guest.goto('/multiplayer');
    await guest.getByRole('button', { name: 'Join' }).first().click();
    await expect(host.locator('.mp-seat')).toHaveCount(2);
    await expect(guest.locator('.mp-seat')).toHaveCount(2);
    // Both seats picked a Pokémon automatically (the pool's first species).
    await expect(host.locator('.mp-seat .mp-mon')).toHaveCount(2);
    await expect(guest.locator('.mp-seat .mp-mon')).toHaveCount(2);
  }

  test('lobby → Dynamo round → the guest taps score on both screens → podium on both', async ({ context }) => {
    test.setTimeout(180_000);
    const host = await context.newPage();
    const guest = await context.newPage();

    await openLobby(host, guest);
    await guest.getByRole('button', { name: 'Ready' }).click();
    await host.getByRole('button', { name: 'Start round' }).click();

    // Both devices open the play page; the guest's species comes from the lobby.
    await host.waitForURL('**/minigames/dynamo?mp=1');
    await guest.waitForURL('**/minigames/dynamo?mp=1');

    // After the countdown both screens show the four lanes, the guest's own lane marked.
    const guestButton = guest.locator('app-minigame-button button');
    await expect(guestButton).toBeEnabled({ timeout: 15_000 });
    await expect(host.locator('app-dynamo-view .lane')).toHaveCount(4);
    await expect(guest.locator('app-dynamo-view .lane')).toHaveCount(4);
    await expect(guest.locator('app-dynamo-view .lane.me')).toHaveCount(1);

    // The guest mashes its button; its lane's energy rises on both screens.
    for (let i = 0; i < 40; i++) {
      await guest.keyboard.press('Space');
      await guest.waitForTimeout(60);
    }
    const guestScore = Number(await guest.locator('app-dynamo-view .lane.me .score').textContent());
    expect(guestScore).toBeGreaterThan(0);
    await expect
      .poll(async () => Number(await host.locator('app-dynamo-view .lane:not(.me) .score').first().textContent()))
      .toBeGreaterThan(0);

    // The host's round end reaches the guest: both show the podium.
    await expect(host.locator('app-minigame-podium')).toBeVisible({ timeout: 90_000 });
    await expect(guest.locator('app-minigame-podium')).toBeVisible({ timeout: 15_000 });
    await expect(guest.getByRole('button', { name: 'Play again' })).toBeVisible();
  });

  test('rematch: both seats confirm, a fresh round starts on both devices', async ({ context }) => {
    test.setTimeout(180_000);
    const host = await context.newPage();
    const guest = await context.newPage();

    await openLobby(host, guest);
    await guest.getByRole('button', { name: 'Ready' }).click();
    await host.getByRole('button', { name: 'Start round' }).click();
    await host.waitForURL('**/minigames/dynamo?mp=1');
    await guest.waitForURL('**/minigames/dynamo?mp=1');

    // Only the host confirming is not enough: the round waits for the guest's vote.
    await expect(host.locator('app-minigame-podium')).toBeVisible({ timeout: 90_000 });
    await expect(guest.locator('app-minigame-podium')).toBeVisible({ timeout: 15_000 });
    await host.getByRole('button', { name: 'Play again' }).click();
    await expect(host.locator('app-minigame-podium')).toBeVisible(); // still the old podium
    await guest.getByRole('button', { name: 'Play again' }).click();

    // A new countdown runs on both devices.
    await expect(host.locator('.countdown')).toBeVisible({ timeout: 10_000 });
    await expect(guest.locator('.countdown')).toBeVisible({ timeout: 10_000 });
    await expect(host.locator('app-dynamo-view .lane')).toHaveCount(4);
    await expect(guest.locator('app-dynamo-view .lane')).toHaveCount(4);
  });
});
