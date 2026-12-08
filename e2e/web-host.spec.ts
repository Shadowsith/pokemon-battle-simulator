import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { test, expect, type Page } from '@playwright/test';

/**
 * Web host end-to-end (docs/local-webserver-concept.md, 10): the Electron
 * plugin's web server serves the built `www/` (run `ng build` first), and a
 * browser acts as the Safari guest — page load over the server, web-guest
 * view, mandatory nickname, session discovery via `/api/session` and a join
 * over the WebSocket. The scripted mini-host answers the hello, so the guest
 * really reaches the lobby over the web server.
 */

const TOKEN = 'e2e-token-0123456789abcdef';
const WEB_ROOT = join(__dirname, '..', 'www');
const SESSION_ID = 'e2e-session';
const PROTOCOL_VERSION = 5;

let server: {
  port: number;
  setSession(txt: Record<string, string> | null): void;
  send(peer: string, data: Buffer): void;
  close(): void;
};
let base: string;

test.skip(
  !existsSync(join(WEB_ROOT, 'index.html')),
  'the web host spec needs a built www/ (ng build)'
);

/** Per-peer message handlers of the scripted mini-host. */
const hostHandlers = new Map<string, (chunk: Buffer) => void>();

test.beforeAll(async () => {
  const { WebHost } = await import('../plugins/local-multiplayer/electron/dist/web-host.mjs');
  /** One framed protocol message (framing.ts: 4-byte big-endian length). */
  const frame = (msg: unknown): Buffer => {
    const payload = Buffer.from(JSON.stringify(msg));
    const header = Buffer.alloc(4);
    header.writeUInt32BE(payload.length, 0);
    return Buffer.concat([header, payload]);
  };
  /** Answers a hello with welcome + lobby, so the guest reaches the lobby. */
  const handleGuest = (peer: string) => (chunk: Buffer) => {
    let msg: Record<string, unknown>;
    try {
      msg = JSON.parse(chunk.subarray(4).toString());
    } catch {
      return;
    }
    if (msg['t'] !== 'hello') return;
    const name = String(msg['name'] ?? '');
    const avatarId = String(msg['avatarId'] ?? 'red');
    server.send(peer, frame({ v: PROTOCOL_VERSION, t: 'welcome', sessionId: SESSION_ID, seat: 1 }));
    server.send(
      'all',
      frame({
        v: PROTOCOL_VERSION,
        t: 'lobby',
        mode: 'pvp-1v1',
        format: 'singles',
        seats: [
          {
            seat: 0,
            peer: null,
            name: 'Rot',
            avatarId: 'red',
            teamPreview: null,
            ready: true,
            connected: true,
          },
          { seat: 1, peer, name, avatarId, teamPreview: null, ready: false, connected: true },
        ],
      })
    );
  };
  server = await WebHost.open({
    preferredPort: 0,
    webRoot: WEB_ROOT,
    token: TOKEN,
    events: {
      // Raw LanEvents contract: `connected` is a boolean here (the plugin
      // converts it to the "connected"/"lost" states for the renderer).
      onPeer: (peer, connected) => {
        if (connected) hostHandlers.set(peer, handleGuest(peer));
        else hostHandlers.delete(peer);
      },
      onData: (peer, chunk) => hostHandlers.get(peer)?.(chunk),
    },
  });
  base = `http://127.0.0.1:${server.port}`;
});

test.afterAll(async () => {
  server?.close();
});

/** The guest page as Safari opens it from the QR code. */
async function openAsGuest(page: Page): Promise<void> {
  await page.goto(`${base}/multiplayer?k=${TOKEN}`, { waitUntil: 'networkidle' });
}

test.describe('web host (Electron plugin)', () => {
  test('serves the app with the web-host meta tag and the web guest view', async ({ page }) => {
    await openAsGuest(page);
    await expect(page).toHaveTitle(/BattleSimulator/);
    expect(
      await page.evaluate(() => document.querySelector('meta[name="pbsim-web-host"]')?.content)
    ).toBe('1');
    // Web guest mode: mandatory nickname, no host section.
    await expect(page.locator('ion-input.mp-nickname')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Spiel erstellen' })).toHaveCount(0);
  });

  test('the guest sees the host session via /api/session, joins it and reaches the lobby', async ({
    page,
  }) => {
    server.setSession({
      id: SESSION_ID,
      name: 'Rot',
      mode: 'pvp-1v1',
      fmt: 'singles',
      seats: '2',
      at: '1',
    });
    try {
      await openAsGuest(page);
      const session = page.locator('.mp-session');
      await expect(session).toHaveCount(1, { timeout: 10_000 });
      await expect(session.locator('strong')).toHaveText('Rot');

      // "Beitreten" is locked until a valid nickname is entered (concept 5.4).
      await expect(session.getByRole('button')).toBeDisabled();
      await page.fill('ion-input.mp-nickname input', 'Gast 1');
      await expect(session.getByRole('button')).toBeEnabled();

      await session.getByRole('button').click();
      // The round trip over the WebSocket: the mini-host welcomed the guest.
      await expect(page.locator('.mp-error')).toHaveCount(0, { timeout: 15_000 });
      await expect(page.locator('.mp-seat')).toHaveCount(2, { timeout: 15_000 });
      await expect(page.locator('.mp-seat').first().locator('strong')).toHaveText('Rot');
      await expect(page.locator('.mp-seat').nth(1).locator('strong')).toHaveText('Gast 1');
    } finally {
      server.setSession(null);
    }
  });

  test('the WebSocket upgrade checks the token', async ({ page }) => {
    await openAsGuest(page);
    await expect(
      page.evaluate(
        (url) =>
          new Promise((resolve, reject) => {
            const ws = new WebSocket(url);
            ws.onopen = () => {
              ws.close();
              resolve('open');
            };
            ws.onerror = () => reject(new Error('handshake failed'));
            setTimeout(() => reject(new Error('handshake timeout')), 5000);
          }),
        `ws://127.0.0.1:${server.port}/ws?k=${TOKEN}`
      )
    ).resolves.toBe('open');
    await expect(
      page.evaluate((url) => {
        const ws = new WebSocket(url);
        return new Promise((resolve) => {
          ws.onerror = () => resolve('refused');
          setTimeout(() => resolve('open'), 2000);
        });
      }, `ws://127.0.0.1:${server.port}/ws?k=falsch`)
    ).resolves.toBe('refused');
  });

  test('media requests answer 206 partial content (Safari requires Range)', async ({ page }) => {
    await openAsGuest(page);
    const res = await page.evaluate(async (root) => {
      const r = await fetch(`${root}/assets/i18n/de.json`, { headers: { Range: 'bytes=0-9' } });
      return { status: r.status, range: r.headers.get('content-range') };
    }, base);
    expect(res.status).toBe(206);
    expect(res.range).toMatch(/^bytes 0-9\/\d+$/);
  });
});
