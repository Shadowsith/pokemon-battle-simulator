import { firstValueFrom } from 'rxjs';
import { BattleEvent } from '../battle/engine/events';
import { TeamPokemon } from '../models/team.model';
import { LobbyMessage, PROTOCOL_VERSION, encodeMessage } from './protocol';
import { LoopbackNetwork, LoopbackTransport } from './loopback-transport';
import { ClientSession, HostSession } from './session';

const APP = '1.0.0';
const legalMoves = async (speciesId: string) =>
  speciesId === 'charizard' ? ['tackle', 'flamethrower'] : ['tackle'];

const team: TeamPokemon[] = [
  {
    speciesNum: 6,
    speciesId: 'charizard',
    name: 'Glurak',
    types: ['Fire', 'Flying'],
    moves: ['flamethrower', 'tackle'],
    item: 'leftovers'
  }
];

const badTeam = [
  { speciesNum: 6, speciesId: 'charizard', name: 'Glurak', types: [], moves: ['surf'], item: null }
];

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function setup(hostOpts: Partial<ConstructorParameters<typeof HostSession>[0]> = {}) {
  const network = new LoopbackNetwork();
  const hostTransport = new LoopbackTransport(network);
  const host = new HostSession({
    transport: hostTransport,
    role: 'host',
    name: 'Host',
    avatarId: 'red',
    appVersion: APP,
    legalMoves,
    format: 'singles',
    maxSeats: 2,
    ...hostOpts
  });
  const info = await host.open();
  const clientTransport = new LoopbackTransport(network);
  const client = new ClientSession({
    transport: clientTransport,
    role: 'client',
    name: 'Gast',
    avatarId: 'blue',
    appVersion: APP,
    target: info
  });
  return { network, host, client, clientTransport, info };
}

function makeClient(network: LoopbackNetwork, info: { sessionId: string } & object, over: Partial<ConstructorParameters<typeof ClientSession>[0]> = {}) {
  return new ClientSession({
    transport: new LoopbackTransport(network),
    role: 'client',
    name: 'Gast',
    avatarId: 'blue',
    appVersion: APP,
    target: info as never,
    ...over
  });
}

describe('multiplayer session over loopback', () => {
  it('handshake: client discovers, joins and gets seat 1; both sides see the lobby', async () => {
    const { host, client, clientTransport, info } = await setup();
    const discovered = await firstValueFrom(clientTransport.discover());
    expect(discovered.map((s) => s.sessionId)).toContain(info.sessionId);

    const hostLobbies: number[] = [];
    const clientLobbies: LobbyMessage[] = [];
    host.lobby$.subscribe((l) => hostLobbies.push(l.seats.length));
    client.lobby$.subscribe((l) => clientLobbies.push(l));

    const welcome = await client.join();
    expect(welcome.seat).toBe(1);
    expect(client.seat).toBe(1);
    expect(hostLobbies).toContain(2);
    expect(clientLobbies.map((l) => l.seats.length)).toContain(2);
    const lobby = clientLobbies.at(-1)!;
    expect(lobby.seats.map((s) => s.name)).toEqual(['Host', 'Gast']);
    expect(lobby.seats[0].peer).toBeNull();
    expect(lobby.seats[1].connected).toBeTrue();
    await host.close();
    await client.close();
  });

  it('team validation: a legal team lands in the lobby, an illegal one is rejected', async () => {
    const { host, client } = await setup();
    await client.join();

    const rejections: string[] = [];
    const lobbies: LobbyMessage[] = [];
    client.teamRejected$.subscribe((r) => rejections.push(r));
    client.lobby$.subscribe((l) => lobbies.push(l));
    client.setTeam(badTeam);
    await sleep(0);
    expect(rejections.length).toBe(1);
    expect(rejections[0]).toContain('Lernset');

    client.setTeam(team);
    await sleep(0);
    const guest = lobbies.at(-1)!.seats.find((s) => s.seat === 1)!;
    expect(guest.teamPreview).toEqual({ count: 1, species: [6], items: ['leftovers'] });
    await host.close();
    await client.close();
  });

  it('start: host starts once everyone is ready; the client receives the engine config', async () => {
    const { host, client } = await setup();
    await client.join();

    expect(await host.setLocalTeam(team)).toBeNull();
    host.setLocalReady(true);
    client.setTeam(team);
    await sleep(0);
    client.setReady(true);
    await sleep(0);

    const started = firstValueFrom(client.start$);
    const config = host.start();
    const received = await started;
    expect(received).toEqual(config);
    expect(config.mode).toBe('pvp-1v1');
    expect(config.format).toBe('singles');
    expect(config.seed).toBeTruthy();
    expect(config.seats.map((s) => [s.seat, s.side, s.pos])).toEqual([
      [0, 'player', null],
      [1, 'opponent', null]
    ]);
    expect(config.teams[1]).toEqual(team);
    await host.close();
    await client.close();
  });

  it('host seat is ready once its team is valid (the host has no ready toggle)', async () => {
    const { host, client } = await setup();
    await client.join();
    expect(await host.setLocalTeam(team)).toBeNull();
    client.setTeam(team);
    await sleep(0);
    client.setReady(true);
    await sleep(0);
    expect(host.seatList.find((s) => s.seat === 0)!.ready).toBeTrue();
    expect(() => host.start()).not.toThrow();
    await host.close();
    await client.close();
  });

  it('start refuses while a seat is not ready', async () => {
    const { host, client } = await setup();
    await client.join();
    await host.setLocalTeam(team);
    host.setLocalReady(true);
    client.setTeam(team);
    await sleep(0);
    expect(() => host.start()).toThrowError(/bereit/);
    await host.close();
    await client.close();
  });

  it('battle relay: request → command → ack and events → client', async () => {
    const { host, client } = await setup();
    await client.join();

    const req$ = firstValueFrom(client.requests$);
    host.sendRequest(1, {
      requestId: 'r1',
      afterSeq: 0,
      kind: 'commands',
      announce: true,
      requests: [{ slot: 'o0', moves: [{ moveId: 'tackle', pp: 35, locked: null }], switches: [] }]
    });
    expect((await req$).requestId).toBe('r1');

    const cmd$ = firstValueFrom(host.commands$);
    client.sendAnswer('r1', { kind: 'commands', cmds: [{ kind: 'move', moveId: 'tackle', target: 'p0' }] });
    const cmd = await cmd$;
    expect(cmd.requestId).toBe('r1');
    expect(cmd.answer).toEqual({ kind: 'commands', cmds: [{ kind: 'move', moveId: 'tackle', target: 'p0' }] });

    const ack$ = firstValueFrom(host.acks$);
    client.sendAck(42);
    expect((await ack$).seq).toBe(42);

    const events: BattleEvent[] = [{ seq: 1, call: { m: 'wait', ms: 300 }, patch: { log: { key: 'battle.log.failed' } } }];
    const ev$ = firstValueFrom(client.events$);
    host.sendEvents(1, events);
    expect((await ev$).events).toEqual(events);
    await host.close();
    await client.close();
  });

  it('rejects a version mismatch and a full session', async () => {
    const { network, host, client, info } = await setup();
    const oldClient = makeClient(network, info, { name: 'Alt', avatarId: 'green', appVersion: '0.9.0' });
    await expectAsync(oldClient.join()).toBeRejectedWithError('Bitte beide Apps aktualisieren.');

    await client.join();
    const third = makeClient(network, info, { name: 'Dritter', avatarId: 'blue' });
    await expectAsync(third.join()).toBeRejectedWithError('Session ist voll.');
    await host.close();
    await client.close();
  });

  it('marks a silent peer as lost after the grace period', async () => {
    const network = new LoopbackNetwork();
    const host = new HostSession({
      transport: new LoopbackTransport(network),
      role: 'host',
      name: 'Host',
      avatarId: 'red',
      appVersion: APP,
      legalMoves,
      pingIntervalMs: 20,
      graceMs: 50
    });
    const info = await host.open();

    // A raw peer that says hello but never answers pings.
    const raw = new LoopbackTransport(network);
    const peerId = await raw.connect(info.sessionId);
    raw.send(
      peerId,
      encodeMessage({
        v: PROTOCOL_VERSION,
        t: 'hello',
        protocol: PROTOCOL_VERSION,
        appVersion: APP,
        name: 'Schweiger',
        avatarId: 'n'
      })
    );

    const lobbies: boolean[] = [];
    host.lobby$.subscribe((l) => {
      const s = l.seats.find((x) => x.name === 'Schweiger');
      if (s) lobbies.push(s.connected);
    });
    const lost$ = firstValueFrom(host.peerEvents$);
    const lost = await Promise.race([lost$, sleep(600).then(() => null)]);
    expect(lost).toEqual({ peer: peerId, state: 'lost' });
    expect(lobbies).toContain(false);
    await host.close();
    await raw.close();
  });
});
