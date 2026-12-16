import { firstValueFrom } from 'rxjs';
import { LoopbackNetwork, LoopbackTransport } from './loopback-transport';
import { HostSession } from './session';
import { ClientSession } from './client-session';
import { APP, legalMoves, makeClient, sleep, team } from './session-spec-util';

/** A 2 vs 2 lobby (pvp-2v2): the host plus `guests` joined guests, every team set and ready. */
async function setupTeam(guests: number) {
  const network = new LoopbackNetwork();
  const host = new HostSession({
    transport: new LoopbackTransport(network),
    role: 'host',
    name: 'Host',
    avatarId: 'red',
    appVersion: APP,
    legalMoves,
    mode: 'pvp-2v2',
    format: 'doubles',
    maxSeats: 4,
  });
  const info = await host.open();
  const four = Array.from({ length: 4 }, () => team[0]);
  expect(await host.setLocalTeam(four)).toBeNull();
  const clients: ClientSession[] = [];
  for (let i = 0; i < guests; i++) {
    const c = makeClient(network, info, { name: `G${i + 1}`, avatarId: `a${i}` });
    await c.join();
    c.setTeam(four);
    await sleep(0);
    c.setReady(true);
    await sleep(0);
    clients.push(c);
  }
  return { network, host, clients, info };
}

async function closeAll(host: HostSession, clients: ClientSession[]): Promise<void> {
  await host.close();
  for (const c of clients) await c.close();
}

describe('2 vs 2 session (pvp-2v2)', () => {
  it('needs all four players before the start', async () => {
    const { host, clients } = await setupTeam(2);
    expect(() => host.start()).toThrowError('2 gegen 2 braucht 4 Spieler.');
    await closeAll(host, clients);
  });

  it('seats four players, refuses a fifth and is spectatable', async () => {
    const { network, host, clients, info } = await setupTeam(3);
    expect(host.seatList.map((s) => s.seat)).toEqual([0, 1, 2, 3]);
    expect(host.info.spectatable).toBeTrue();
    const late = makeClient(network, info, { name: 'Spät', avatarId: 'x' });
    await expectAsync(late.join()).toBeRejectedWithError('Session ist voll.');
    await closeAll(host, clients);
  });

  it('starts host + seat 1 against seats 2 + 3, three Pokémon each, every guest on its own position', async () => {
    const { host, clients } = await setupTeam(3);
    const starts = clients.map((c) => firstValueFrom(c.start$));
    const config = host.start();
    expect(config.mode).toBe('pvp-2v2');
    expect(config.format).toBe('doubles');
    expect(config.seats.map((s) => [s.seat, s.side, s.pos])).toEqual([
      [0, 'player', 0],
      [1, 'player', 1],
      [2, 'opponent', 0],
      [3, 'opponent', 1],
    ]);
    expect(Object.values(config.teams).every((t) => t.length === 3)).toBeTrue();
    const received = await Promise.all(starts);
    // The partner's team stays whole, the foes' travel without held items.
    expect(received[0].teams[0][0].item).toBe('leftovers');
    expect(received[0].teams[2][0].item ?? null).toBeNull();
    expect(received[1].teams[3][0].item).toBe('leftovers');
    expect(received[1].teams[1][0].item ?? null).toBeNull();
    await closeAll(host, clients);
  });

  it('routes a request to the one seat it asks', async () => {
    const { host, clients } = await setupTeam(3);
    host.start();
    const asked = clients.map(() => 0);
    clients.forEach((c, i) => c.requests$.subscribe(() => asked[i]++));
    host.sendRequest(2, { requestId: 'opponent-1', afterSeq: 0, kind: 'replacement', slot: 'o0', options: [1] });
    await sleep(10);
    expect(asked).toEqual([0, 1, 0]);
    await closeAll(host, clients);
  });
});
