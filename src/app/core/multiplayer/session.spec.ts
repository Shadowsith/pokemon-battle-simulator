import { trainerLabel } from '../models/trainer.model';
import { BehaviorSubject, Subject, filter, firstValueFrom } from 'rxjs';
import { BattleEvent, EngineConfig } from '../battle/engine/events';
import { BattlePokemon, freshBoosts, freshStatus } from '../models/pokemon.model';
import { TeamPokemon } from '../models/team.model';
import { LobbyMessage, EventsMessage, PROTOCOL_VERSION, decodeMessage, encodeMessage } from './protocol';
import { PeerEvent, PeerMessage, SessionInfo } from './transport';
import { LoopbackNetwork, LoopbackTransport } from './loopback-transport';
import { CoopRun } from './coop-run';
import { HostSession } from './session';
import { ClientSession } from './client-session';
import { BattleLink } from './battle-link';
import { defaultTournamentConfig } from '../models/tournament.model';
import { APP, legalMoves, makeClient, setup, sleep, team } from './session-spec-util';

const badTeam = [
  { speciesNum: 6, speciesId: 'charizard', name: 'Glurak', types: [], moves: ['surf'], item: null }
];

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

  it('lobby teamPreview is per viewer: a guest sees only its own items, a spectator none, the host screen stays unfiltered', async () => {
    const { network, host, client, info } = await setup();
    await client.join();
    const hostLobbies: LobbyMessage[] = [];
    const guestLobbies: LobbyMessage[] = [];
    host.lobby$.subscribe((l) => hostLobbies.push(l));
    client.lobby$.subscribe((l) => guestLobbies.push(l));
    await host.setLocalTeam(team);
    client.setTeam(team);
    await sleep(0);

    // The guest's lobby: its own items are present, the foe's are null (species stay visible).
    const guestLobby = guestLobbies.at(-1)!;
    expect(guestLobby.seats.find((s) => s.seat === 1)!.teamPreview).toEqual({ count: 1, species: [6], items: ['leftovers'] });
    const foeInGuest = guestLobby.seats.find((s) => s.seat === 0)!;
    expect(foeInGuest.teamPreview!.species).toEqual([6]);
    expect(foeInGuest.teamPreview!.items).toEqual([null]);

    // The host's own screen reads the unfiltered message.
    const hostLobby = hostLobbies.at(-1)!;
    expect(hostLobby.seats.map((s) => s.teamPreview!.items)).toEqual([['leftovers'], ['leftovers']]);

    // A spectator's lobby carries no items at all.
    const spec = makeClient(network, info, { name: 'Zoe', avatarId: 'green' });
    const specLobbies: LobbyMessage[] = [];
    spec.lobby$.subscribe((l) => specLobbies.push(l));
    await spec.join('spectator');
    await sleep(0);
    const specLobby = specLobbies.at(-1)!;
    expect(specLobby.seats.length).toBe(2);
    expect(specLobby.seats.every((s) => s.teamPreview!.items.every((i) => i === null))).toBeTrue();

    await host.close();
    await client.close();
    await spec.close();
  });

  it('team validation: a guest team keeps its natures on the host; an unknown nature is rejected', async () => {
    const { host, client } = await setup();
    await client.join();

    const rejections: string[] = [];
    client.teamRejected$.subscribe((r) => rejections.push(r));
    client.setTeam([{ ...team[0], nature: 'notanature' }]);
    await sleep(0);
    expect(rejections.length).toBe(1);
    expect(rejections[0]).toContain('Unbekanntes Wesen');

    client.setTeam([{ ...team[0], nature: 'timid' }]);
    await sleep(0);
    expect(await host.setLocalTeam(team)).toBeNull();
    host.setLocalReady(true);
    client.setReady(true);
    await sleep(0);
    const started = firstValueFrom(client.start$);
    const config = host.start();
    await started;
    expect(config.teams[1][0].nature).toBe('timid');
    expect(config.teams[0][0].nature).toBeUndefined();
    await host.close();
    await client.close();
  });

  it('coop start: both players on the player side, three Pokémon each, plus the NPC', async () => {
    const { host, client } = await setup({ mode: 'coop', format: 'doubles' });
    await client.join();
    const six = Array.from({ length: 6 }, () => team[0]);
    expect(await host.setLocalTeam(six)).toBeNull();
    client.setTeam(six);
    await sleep(0);
    client.setReady(true);
    await sleep(0);

    const npc = {
      avatarId: 'brock',
      team: [{ speciesNum: 74, name: 'Kleinstein', types: ['Rock', 'Ground'], moves: ['tackle'], item: null }]
    };
    const started = firstValueFrom(client.start$);
    const config = host.start({ npc });
    const received = await started;
    // Coop: both seats share the player side, so both teams stay whole for the
    // guest; the NPC is its foe — its team travels without moves or item.
    expect(received).toEqual({ ...config, npc: { ...npc, team: [{ ...npc.team[0], moves: [], item: null }] } });
    expect(received.teams[0]).toEqual(config.teams[0]);
    expect(received.teams[1]).toEqual(config.teams[1]);
    expect(config.mode).toBe('coop');
    expect(config.seats.map((s) => [s.seat, s.side, s.pos])).toEqual([
      [0, 'player', 0],
      [1, 'player', 1]
    ]);
    expect(config.teams[0].length).toBe(3);
    expect(config.teams[1].length).toBe(3);
    expect(config.npc).toEqual(npc);
    // A rematch keeps the NPC.
    expect(host.restart().npc).toEqual(npc);
    await host.close();
    await client.close();
  });

  it('coop run: "Weiter" from both seats starts the next trainer; nothing follows a lost run', async () => {
    const choice = { challenge: 'gyms' as const, regionId: 'kanto' };
    const { host, client } = await setup({ mode: 'coop-run', format: 'doubles', run: choice });
    const lobbies: LobbyMessage[] = [];
    client.lobby$.subscribe((l) => lobbies.push(l));
    await client.join();
    expect(lobbies.at(-1)?.run).toEqual(choice);
    expect(await host.setLocalTeam(team)).toBeNull();
    client.setTeam(team);
    await sleep(0);
    client.setReady(true);
    await sleep(0);

    const run = new CoopRun(choice);
    host.nextStart = () => run.next();
    const starts: EngineConfig[] = [];
    client.start$.subscribe((c) => starts.push(c));
    host.start(run.next()!);
    await sleep(0);
    expect(starts[0].run?.index).toBe(0);
    expect(starts[0].background?.scene).toBe(run.next()!.background!.scene);

    run.record(0, true, null);
    host.setLocalRematch(true);
    client.setRematch(true);
    await sleep(0);
    expect(starts.length).toBe(2);
    expect(starts[1].run?.index).toBe(1);
    expect(starts[1].npc?.name).toBe(run.member.name);

    run.record(1, false, null);
    host.setLocalRematch(true);
    client.setRematch(true);
    await sleep(0);
    expect(starts.length).toBe(2); // the run is over: no further start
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
    // Per-viewer start (W3-A): the guest's own team arrives whole, the host's
    // team without moves, item, ability or nature; the host keeps the full config.
    expect(received.mode).toBe('pvp-1v1');
    expect(received.format).toBe('singles');
    expect(received.seed).toBe(config.seed);
    expect(received.seats).toEqual(config.seats);
    expect(received.teams[1]).toEqual(team);
    expect(received.teams[0]).toEqual([
      { speciesNum: 6, speciesId: 'charizard', name: 'Glurak', types: ['Fire', 'Flying'], moves: [], item: null }
    ]);
    expect(config.teams[1]).toEqual(team);
    expect(config.teams[0]).toEqual(team);
    expect(config.seats.map((s) => [s.seat, s.side, s.pos])).toEqual([
      [0, 'player', null],
      [1, 'opponent', null]
    ]);
    await host.close();
    await client.close();
  });

  it('tournament: settings in the lobby, the state reaches the guest (also after a reattach), guest messages reach the host, the final is 1 vs 1 with full teams', async () => {
    const config = { ...defaultTournamentConfig(), size: 4 as const };
    const { network, host, client, info } = await setup({ mode: 'tournament', tournament: config });
    const lobbies: LobbyMessage[] = [];
    client.lobby$.subscribe((l) => lobbies.push(l));
    await client.join();
    await sleep(0);
    expect(lobbies.at(-1)?.mode).toBe('tournament');
    expect(lobbies.at(-1)?.tournament?.size).toBe(4);

    const states: unknown[] = [];
    client.tournament$.subscribe((s) => states.push(s));
    host.setTournament({ round: 1 });
    await sleep(0);
    expect(states).toEqual([{ round: 1 }]);

    const fromGuest: string[] = [];
    host.tournament$.subscribe(({ seat, msg }) => fromGuest.push(`${seat}:${msg.t}`));
    client.sendTournamentReport(0, 1, true);
    client.sendTournamentFight(1, 0);
    await sleep(0);
    expect(fromGuest).toEqual(['1:tournamentReport', '1:tournamentFight']);

    // A guest that rejoins with the same device id gets the latest state.
    const again = makeClient(network, info, { name: 'Gast', avatarId: 'blue' });
    (again as unknown as { clientId: string }).clientId = (client as unknown as { clientId: string }).clientId;
    const resent: unknown[] = [];
    again.tournament$.subscribe((s) => resent.push(s));
    await again.join();
    await sleep(0);
    expect(resent).toEqual([{ round: 1 }]);

    await host.setLocalTeam([...team, ...team, ...team, ...team]);
    again.setTeam([...team, ...team, ...team, ...team]);
    await sleep(0);
    again.setReady(true);
    await sleep(0);
    const final = host.start({ tournament: { round: 1, index: 0 } });
    expect(final.tournament).toEqual({ round: 1, index: 0 });
    expect(final.seats.map((s) => [s.seat, s.side, s.pos])).toEqual([
      [0, 'player', null],
      [1, 'opponent', null]
    ]);
    expect(final.teams[0].length).toBe(4);
    await host.close();
    await client.close();
    await again.close();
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
      requests: [{ slot: 'o0', moves: [{ moveId: 'tackle', pp: 35, locked: null }], switches: [], items: [] }]
    });
    expect((await req$).request.requestId).toBe('r1');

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

  it('per-viewer events (W3-A): a guest never receives the foe party\'s unrevealed items', async () => {
    const { host, client } = await setup();
    await client.join();
    await host.setLocalTeam(team);
    client.setTeam(team);
    await sleep(0);
    client.setReady(true);
    await sleep(0);
    host.start();

    const withItem = (item: string | null): BattlePokemon[] => [
      { dexId: 6, name: 'Glurak', maxHp: 300, currentHp: 300, types: ['Fire', 'Flying'], status: freshStatus(), boosts: freshBoosts(), item, itemRevealed: false }
    ];
    const got: BattleEvent[] = [];
    client.events$.subscribe((m) => got.push(...m.events));
    host.sendEvents(1, [
      {
        seq: 1,
        call: null,
        patch: { playerTeam: withItem('leftovers'), opponentTeam: withItem('blacksludge') }
      }
    ]);
    await sleep(0);
    expect(got.length).toBe(1);
    // The guest (seat 1) plays the engine's opponent side: its own party stays
    // whole, the host's party loses the unrevealed item on the wire.
    expect(got[0].patch!.playerTeam![0].item).toBeNull();
    expect(got[0].patch!.opponentTeam![0].item).toBe('blacksludge');
    await host.close();
    await client.close();
  });

  it('rejects a version mismatch and a full session', async () => {
    const { network, host, client, info } = await setup();
    const oldClient = makeClient(network, info, { name: 'Alt', avatarId: 'green', appVersion: '0.9.0' });
    await expectAsync(oldClient.join()).toBeRejectedWithError('Bitte alle Apps aktualisieren.');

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

  it('leave: a clean close ends the peer at once, without waiting out the grace period', async () => {
    const { host, client } = await setup();
    await client.join();
    const lost$ = firstValueFrom(host.peerEvents$);
    await client.close();
    const lost = await lost$;
    expect(lost.state).toBe('lost');
    expect(typeof lost.peer).toBe('string');
    expect(host.seatList.find((s) => s.seat === 1)!.connected).toBeFalse();
    await host.close();
  });

  it('start: the config carries a host-picked background and the turn timer when enabled', async () => {
    const { host, client } = await setup({ turnSeconds: 60 });
    await client.join();
    await host.setLocalTeam(team);
    client.setTeam(team);
    await sleep(0);
    client.setReady(true);
    await sleep(0);
    const config = host.start();
    expect(config.background).toBeDefined();
    expect(['grass', 'forest', 'water', 'beach', 'city', 'arena']).toContain(config.background!.scene);
    expect(['day', 'night']).toContain(config.background!.time);
    expect(config.turnSeconds).toBe(60);
    await host.close();
    await client.close();
  });

  it('rematch: once both seats confirm, the host restarts with a fresh seed and field', async () => {
    const { host, client } = await setup();
    await client.join();
    await host.setLocalTeam(team);
    client.setTeam(team);
    await sleep(0);
    client.setReady(true);
    await sleep(0);
    const starts: EngineConfig[] = [];
    client.start$.subscribe((c) => starts.push(c));
    host.start();
    expect(() => host.start()).toThrowError(/bereits begonnen/);

    host.setLocalRematch(true);
    client.setRematch(true);
    await sleep(0);
    expect(starts.length).toBe(2);
    expect(starts[1].seed).not.toBe(starts[0].seed);
    expect(starts[1].background).toBeDefined();
    // And a third battle can be started the same way.
    host.setLocalRematch(true);
    client.setRematch(true);
    await sleep(0);
    expect(starts.length).toBe(3);
    await host.close();
    await client.close();
  });

  it('toLobby: a guest asks, the host reopens the lobby for everyone; a new start works from there', async () => {
    const { host, client } = await setup();
    await client.join();
    await host.setLocalTeam(team);
    client.setTeam(team);
    await sleep(0);
    client.setReady(true);
    await sleep(0);
    const starts: EngineConfig[] = [];
    client.start$.subscribe((c) => starts.push(c));
    let hostReturns = 0;
    let clientReturns = 0;
    host.lobbyReturn$.subscribe(() => hostReturns++);
    client.lobbyReturn$.subscribe(() => clientReturns++);
    const lobbies: LobbyMessage[] = [];
    client.lobby$.subscribe((l) => lobbies.push(l));
    host.start();

    client.requestLobby();
    await sleep(0);
    expect(hostReturns).toBe(1);
    expect(clientReturns).toBe(1);
    // Every seat is unready again, the teams stay.
    const lobby = lobbies.at(-1)!;
    expect(lobby.seats.every((s) => !s.ready)).toBeTrue();
    expect(lobby.seats.every((s) => !!s.teamPreview)).toBeTrue();
    // A rematch vote no longer starts anything; a second request is ignored.
    host.setLocalRematch(true);
    client.setRematch(true);
    host.returnToLobby();
    await sleep(0);
    expect(starts.length).toBe(1);
    expect(hostReturns).toBe(1);
    // Ready again: the host can start a fresh battle.
    expect(() => host.start()).toThrowError(/nicht bereit/);
    host.setLocalReady(true);
    client.setReady(true);
    await sleep(0);
    host.start();
    await sleep(0);
    expect(starts.length).toBe(2);
    await host.close();
    await client.close();
  });

  it('reconnect: a dropped guest that rejoins gets a snapshot plus the missed events and the reattach signal', async () => {
    const { network, host, client, clientTransport, info } = await setup();
    await client.join();
    await host.setLocalTeam(team);
    client.setTeam(team);
    await sleep(0);
    client.setReady(true);
    await sleep(0);
    host.start();
    host.snapshotProvider = (seq) => ({ fakeView: true, seq });

    const events: BattleEvent[] = [
      { seq: 1, call: { m: 'wait', ms: 10 } },
      { seq: 2, call: { m: 'cry', dexId: 6 } }
    ];
    host.sendEvents(1, events);
    await sleep(0);

    // The guest's transport drops (no leave message, like a Wi-Fi hiccup).
    await clientTransport.close();
    await sleep(0);
    expect(host.seatList.find((s) => s.seat === 1)!.connected).toBeFalse();

    // The guest rejoins with the same trainer identity.
    const reattach$ = firstValueFrom(host.reattach$);
    const client2 = makeClient(network, info);
    const snap$ = firstValueFrom(client2.snapshot$);
    const backlog$ = firstValueFrom(client2.events$);
    const welcome = await client2.join();
    expect(welcome.seat).toBe(1);

    expect((await snap$).view).toEqual({ fakeView: true, seq: 2 });
    expect((await backlog$).events).toEqual(events);
    expect(typeof (await reattach$)).toBe('string'); // reattach$ carries the reattached peer id
    await host.close();
    await client2.close();
  });
  it('auto-reconnect: a dropped guest connects again on its own, gets the missed events and keeps its seat', async () => {
    const { network, host, info } = await setup();
    const guestTransport = new LoopbackTransport(network);
    const client = makeClient(network, info, { transport: guestTransport, reconnectRetryMs: 10 });
    await client.join();
    await host.setLocalTeam(team);
    client.setTeam(team);
    await sleep(0);
    client.setReady(true);
    await sleep(0);
    host.start();
    host.snapshotProvider = (seq) => ({ fakeView: true, seq });
    host.sendEvents(1, [{ seq: 1, call: { m: 'wait', ms: 10 } }]);
    await sleep(0);

    const hostStates: string[] = [];
    const guestStates: string[] = [];
    host.peerEvents$.subscribe((e) => hostStates.push(e.state));
    client.peerEvents$.subscribe((e) => guestStates.push(e.state));
    const reattach$ = firstValueFrom(host.reattach$);
    const snap$ = firstValueFrom(client.snapshot$);

    // A Wi-Fi hiccup: no leave message; the host goes on while the guest is away.
    guestTransport.drop();
    expect(host.seatList[1].connected).toBeFalse();
    const missed: BattleEvent = { seq: 2, call: { m: 'cry', dexId: 6 } };
    host.sendEvents(2, [missed]);
    const backlog$ = firstValueFrom(client.events$);

    await reattach$;
    expect((await snap$).view).toEqual({ fakeView: true, seq: 2 });
    expect((await backlog$).events).toContain(missed);
    expect(host.seatList[1].connected).toBeTrue();
    expect(host.seatList.length).toBe(2);
    expect(hostStates).toEqual(['interrupted', 'connected']);
    expect(guestStates).toEqual(['interrupted', 'connected']);
    await host.close();
    await client.close();
  });

  it('auto-reconnect: a host that stays away is lost once the grace period runs out', async () => {
    const network = new LoopbackNetwork();
    const hostTransport = new LoopbackTransport(network);
    const host = new HostSession({
      transport: hostTransport,
      role: 'host',
      name: 'Host',
      avatarId: 'red',
      appVersion: APP,
      legalMoves,
      pingIntervalMs: 20,
      graceMs: 1000
    });
    const info = await host.open();
    const client = makeClient(network, info, { pingIntervalMs: 20, graceMs: 120, reconnectRetryMs: 10 });
    await client.join();
    const states: string[] = [];
    client.peerEvents$.subscribe((e) => states.push(e.state));
    const lost$ = firstValueFrom(client.peerEvents$.pipe(filter((e) => e.state === 'lost')));

    // The host vanishes from the network without a leave message.
    network.unregister(info.sessionId);
    hostTransport.drop();
    await lost$;
    expect(states).toEqual(['interrupted', 'lost']);
    await host.close();
    await client.close();
  });
});

describe('parallel tournament battles (part C)', () => {
  async function setup4() {
    const network = new LoopbackNetwork();
    const host = new HostSession({
      transport: new LoopbackTransport(network),
      role: 'host',
      name: 'Host',
      avatarId: 'red',
      appVersion: APP,
      legalMoves,
      mode: 'tournament',
      format: 'singles',
      maxSeats: 8,
      tournament: { ...defaultTournamentConfig(), size: 8 }
    });
    const info = await host.open();
    const guests: ClientSession[] = [];
    for (let i = 0; i < 4; i++) {
      const g = makeClient(network, info, { name: `G${i}`, avatarId: `a${i}` });
      await g.join();
      guests.push(g);
    }
    return { network, host, guests, info };
  }

  it('seats up to maxSeats join; after begin() no new device is accepted', async () => {
    const { network, host, guests, info } = await setup4();
    expect(host.seatList.length).toBe(5);
    expect(guests.map((g) => g.seat)).toEqual([1, 2, 3, 4]);
    host.begin();
    const late = makeClient(network, info, { name: 'Spät', avatarId: 'x' });
    await expectAsync(late.join()).toBeRejectedWithError('Die Session hat bereits begonnen.');
    await host.close();
    for (const g of guests) await g.close();
  });

  it('two guest-vs-guest battles run in parallel, each guest gets only its battle', async () => {
    const { network, host, guests, info } = await setup4();
    await host.setLocalTeam(team);
    for (const g of guests) {
      g.setTeam(team);
      await sleep(0);
      g.setReady(true);
      await sleep(0);
    }
    host.begin();

    const starts: string[][] = guests.map(() => []);
    guests.forEach((g, i) => g.start$.subscribe((c) => starts[i].push(c.tournament ? `${c.tournament.round}:${c.tournament.index}` : 'main')));

    // Match "0:0" between seats 1 and 2, match "0:1" between seats 3 and 4.
    const cfgA = host.startBattle('0:0', [1, 2], { tournament: { round: 0, index: 0 } });
    const cfgB = host.startBattle('0:1', [3, 4], { tournament: { round: 0, index: 1 } });
    expect(cfgA.tournament).toEqual({ round: 0, index: 0 });
    expect(cfgB.seats.map((s) => s.seat)).toEqual([3, 4]);
    await sleep(0);
    expect(starts[0]).toEqual(['0:0']);
    expect(starts[1]).toEqual(['0:0']);
    expect(starts[2]).toEqual(['0:1']);
    expect(starts[3]).toEqual(['0:1']);

    // Events carry the battle id; each guest only receives its own battle's.
    const got: Record<number, string[]> = { 1: [], 2: [], 3: [], 4: [] };
    guests.forEach((g, i) => g.events$.subscribe((m) => got[i + 1].push(m.battle ?? 'main')));
    host.sendEvents(1, [{ seq: 1, call: { m: 'wait', ms: 10 } }], '0:0');
    host.sendEvents(1, [{ seq: 1, call: { m: 'cry', dexId: 6 } }], '0:1');
    await sleep(0);
    expect(got[1]).toEqual(['0:0']);
    expect(got[2]).toEqual(['0:0']);
    expect(got[3]).toEqual(['0:1']);
    expect(got[4]).toEqual(['0:1']);

    // Requests go to the battle's seats only, with its battle id.
    const reqs: Record<number, string[]> = { 1: [], 2: [], 3: [], 4: [] };
    guests.forEach((g, i) => g.requests$.subscribe((m) => reqs[i + 1].push(m.battle ?? 'main')));
    host.sendRequest(1, { requestId: 'r1', afterSeq: 1, kind: 'commands', announce: true, requests: [] }, '0:0');
    host.sendRequest(4, { requestId: 'r2', afterSeq: 1, kind: 'commands', announce: true, requests: [] }, '0:1');
    await sleep(0);
    expect(reqs[1]).toEqual(['0:0']);
    expect(reqs[2]).toEqual([]);
    expect(reqs[3]).toEqual([]);
    expect(reqs[4]).toEqual(['0:1']);

    // A reattached guest gets the catch-up of its own battle only.
    const battleA = host.battle('0:0')!;
    battleA.snapshotProvider = () => ({ view: 'A' });
    host.battle('0:1')!.snapshotProvider = () => ({ view: 'B' });
    const again = makeClient(network, info, { name: 'G0', avatarId: 'a0' });
    (again as unknown as { clientId: string }).clientId = (guests[0] as unknown as { clientId: string }).clientId;
    const snaps: unknown[] = [];
    const backlog: string[] = [];
    again.snapshot$.subscribe((m) => snaps.push(m.view));
    again.events$.subscribe((m) => backlog.push(m.battle ?? 'main'));
    await again.join();
    await sleep(0);
    expect(snaps).toEqual([{ view: 'A' }]);
    expect(backlog).toEqual(['0:0']);
    await host.close();
    for (const g of [...guests, again]) await g.close();
  });

  it('a guest that answers with its battle id is routed to that battle', async () => {
    const { host, guests } = await setup4();
    await host.setLocalTeam(team);
    for (const g of guests) {
      g.setTeam(team);
      await sleep(0);
    }
    host.begin();
    host.startBattle('0:0', [1, 2], { tournament: { round: 0, index: 0 } });
    await sleep(0);
    const seen: string[] = [];
    host.seatCommands$.subscribe(({ seat, msg }) => seen.push(`${seat}:${msg.battle}:${msg.requestId}`));
    guests[0].sendAnswer('r1', { kind: 'forfeit' }, '0:0');
    await sleep(0);
    expect(seen).toEqual(['1:0:0:r1']);
    await host.close();
    for (const g of guests) await g.close();
  });

  it('a web guest (peer "wN") may leave out the nickname (trainer label instead); a reconnect with the same clientId is no collision', async () => {
    // A stub transport whose guest connects as "w1" — the peer id of a browser
    // guest over the host's web server (docs/local-webserver-concept.md, 5.4).
    const messages$ = new Subject<PeerMessage>();
    const sent: { peer: string; msg: unknown }[] = [];
    const transport = {
      kind: 'lan' as const,
      advertise: () => Promise.resolve(),
      discover: () => new BehaviorSubject<SessionInfo[]>([]),
      connect: () => Promise.resolve('w1'),
      send: (peer: string, msg: Uint8Array) => sent.push({ peer, msg: decodeMessage(msg) }),
      messages: () => messages$.asObservable(),
      peerEvents: () => new Subject<PeerEvent>(),
      close: async () => {},
    };
    const { host, info } = await setup();
    // Re-open the host on the stub transport: setup() already created one; use a fresh host instead.
    await host.close();

    const webHost = new HostSession({
      transport: transport as never,
      role: 'host',
      name: 'Host',
      avatarId: 'red',
      appVersion: APP,
      legalMoves,
      format: 'singles',
      maxSeats: 2,
    });
    await webHost.open();

    const hello = (name: string, clientId?: string, avatarId = 'red') =>
      messages$.next({
        peer: 'w1',
        msg: encodeMessage({
          v: PROTOCOL_VERSION,
          t: 'hello',
          protocol: PROTOCOL_VERSION,
          appVersion: APP,
          name,
          avatarId,
          ...(clientId ? { clientId } : {}),
        }) as never,
      });

    hello('ab'); // too short and not the trainer label: refused
    await sleep(0);
    expect(sent.at(-1)?.msg).toEqual({ v: PROTOCOL_VERSION, t: 'reject', reason: 'Bitte einen gültigen Nickname eingeben.' });

    hello('Gast 1', 'cl-web'); // valid: welcomed
    await sleep(0);
    // The lobby broadcast is per viewer now, so count the welcomes, not the last frame.
    const welcomesTo = () => sent.filter((s) => s.peer === 'w1' && (s.msg as { t?: string }).t === 'welcome');
    expect(welcomesTo().length).toBe(1);
    expect(info.sessionId).toBeTruthy();

    // The same clientId reconnecting (with its nickname) is no name collision.
    hello('Gast 1', 'cl-web');
    await sleep(0);
    expect(welcomesTo().length).toBe(2);

    // No nickname: welcomed under the trainer sprite's label.
    hello('', 'cl-web', 'n');
    await sleep(0);
    expect(welcomesTo().length).toBe(3);
    expect(webHost.seatList.find((s) => s.clientId === 'cl-web')?.name).toBe(trainerLabel('n'));
    // A label shorter than 3 characters is accepted when it matches the avatar.
    hello(trainerLabel('n'), 'cl-web', 'n');
    await sleep(0);
    expect(welcomesTo().length).toBe(4);
    await webHost.close();
  });
});
