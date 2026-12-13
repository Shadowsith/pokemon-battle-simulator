import { Page, expect } from '@playwright/test';

/** A battle-ready team stored the way TeamService persists it (pbs.teams + pbs.activeTeamId). */
const E2E_TEAM = [
  {
    speciesNum: 6,
    speciesId: 'charizard',
    name: 'Glurak',
    types: ['Fire', 'Flying'],
    moves: ['flamethrower', 'ember'],
    item: null
  },
  {
    speciesNum: 9,
    speciesId: 'blastoise',
    name: 'Turtok',
    types: ['Water'],
    moves: ['surf', 'watergun'],
    item: null
  }
];

/** addInitScript payload: the start intro overlay stays off (e2e/intro.spec.ts covers it). */
export const NO_INTRO_INIT = `localStorage.setItem('pbs.settings.showIntro', 'false');`;

/** addInitScript payload: every page in the context starts with an active, battle-ready team (and no start intro). */
export const SEED_TEAM_INIT = `
  localStorage.setItem('pbs.teams', JSON.stringify([{ id: 'e2e', name: 'E2E', pokemon: ${JSON.stringify(
    E2E_TEAM
  )} }]));
  localStorage.setItem('pbs.activeTeamId', 'e2e');
  ${NO_INTRO_INIT}
`;

/** Team-select → random battle → on the battle page (VS intro still up). */
export async function startRandomBattle(page: Page): Promise<void> {
  await page.goto('/');
  await page.getByRole('button', { name: 'Start random battle' }).click();
  await page.waitForURL('**/battle');
  await page.locator('.trainer-overlay.intro').waitFor();
}

/** Dismiss the VS intro (unless its timer already did) and wait for the main menu. */
export async function beginFight(page: Page): Promise<void> {
  const cta = page.locator('.trainer-overlay.intro .trainer-cta');
  const menu = page.locator('.action-panel .menu-btn').first();
  await cta.or(menu).first().waitFor();
  if (await cta.isVisible()) await cta.click().catch(() => undefined);
  await menu.waitFor();
}

/** Open the fight menu and pick the first available move; resolves once the turn settled
 *  (opponent HP changed, or the battle ended, or the next question is showing). */
export async function pickFirstMove(page: Page): Promise<void> {
  const before = await fieldHp(page);
  await page.locator('.action-panel .menu-btn:not([disabled])').first().click(); // "Kampf"
  await page.locator('.move-btn').first().waitFor();
  await page.locator('.move-btn:not([disabled])').first().click();
  // Doubles: a single-target move asks for its target; take the first foe.
  const foe = page.locator('.target-entry:not(.ally)').first();
  await foe
    .waitFor({ timeout: 1500 })
    .then(() => foe.click())
    .catch(() => undefined);
  await waitSettled(page, before);
}

/** Wait until the battle is idle again after a committed action. */
export async function waitSettled(page: Page, hpBefore?: string): Promise<void> {
  const before = hpBefore ?? (await fieldHp(page));
  await expect
    .poll(
      async () => {
        const hp = await fieldHp(page);
        const ended = await page.locator('.trainer-overlay.result').count();
        const question = await page.locator('.action-panel .menu-btn, .action-panel .party-list').count();
        return hp !== before || ended > 0 || question > 0 ? 'settled' : 'busy';
      },
      { timeout: 60_000 }
    )
    .toBe('settled');
}

/** The log line on the battle page. */
export function logLine(page: Page) {
  return page.locator('.battle-log');
}

/** HP bar widths (style percentages) of one side's HUDs, in slot order. */
async function hpBars(page: Page, side: 'player' | 'opponent'): Promise<string[]> {
  return page
    .locator(`.${side}-hud .hp-fill`)
    .evaluateAll((els) => els.map((el) => (el as HTMLElement).style.width));
}

/** A string that changes whenever any HP bar on the field changes. */
export async function fieldHp(page: Page): Promise<string> {
  return JSON.stringify([await hpBars(page, 'player'), await hpBars(page, 'opponent')]);
}

/**
 * Both battle pages show the same HP. PvP: the guest sees the battle mirrored,
 * so the host's player side is the guest's opponent side and vice versa.
 * Coop (`mirrored` false): both players stand on the same side.
 */
export async function expectInSync(host: Page, guest: Page, mirrored = true): Promise<void> {
  const [mine, theirs] = mirrored ? (['opponent', 'player'] as const) : (['player', 'opponent'] as const);
  await expect
    .poll(async () => {
      const h = JSON.stringify([await hpBars(host, 'player'), await hpBars(host, 'opponent')]);
      const g = JSON.stringify([await hpBars(guest, mine), await hpBars(guest, theirs)]);
      return h === g ? 'in sync' : `host ${h} ≠ guest ${g}`;
    })
    .toBe('in sync');
}

/**
 * Like {@link pickFirstMove}, but only commits the move: it does not wait for
 * the turn to settle. Online battles resolve a turn only after both players
 * committed, so a spec that awaits one page's settle would deadlock — commit
 * on both pages first, then settle.
 */
export async function commitFirstMove(page: Page): Promise<void> {
  await page.locator('.action-panel .menu-btn:not([disabled])').first().click(); // "Kampf"
  await page.locator('.move-btn').first().waitFor();
  await page.locator('.move-btn:not([disabled])').first().click();
  // Doubles: a single-target move asks for its target; take the first foe.
  const foe = page.locator('.target-entry:not(.ally)').first();
  await foe
    .waitFor({ timeout: 1500 })
    .then(() => foe.click())
    .catch(() => undefined);
}

/**
 * Both battle pages show the same current log line: lines are viewer-rendered
 * from the same log data, so the texts must match once both pages caught up.
 */
export async function expectLogInSync(a: Page, b: Page): Promise<void> {
  await expect
    .poll(async () => {
      const [x, y] = await Promise.all([logLine(a).textContent(), logLine(b).textContent()]);
      return x === y ? 'in sync' : `${x} ≠ ${y}`;
    })
    .toBe('in sync');
}
