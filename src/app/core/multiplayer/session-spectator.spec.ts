import { EngineConfig } from '../battle/engine/events';
import { EventsMessage, LobbyMessage, SnapshotMessage } from './protocol';
import { LoopbackNetwork, LoopbackTransport } from './loopback-transport';
import { HostSession } from './session';
import { ClientSession } from './client-session';
import { BattleLink } from './battle-link';
import { MAX_SPECTATORS } from './spectator-roster';
import { defaultTournamentConfig } from '../models/tournament.model';
import { makeClient, setup, sleep, team } from './session-spec-util';

/** The spectator protocol (v6) over loopback, split off session.spec.ts. */
describe('spectators (protocol v6)', () => {
  /** A started 1 vs 1 battle between host and guest, plus a makeSpectator helper. */
  async function setupBattle(hostOpts: Partial<ConstructorParameters<typeof HostSession>[0]> = {}) {
    const { network, host, client, info } = await setup(hostOpts);
    await client.join();
    await host.setLocalTeam(team);
    client.setTeam(team);
    await sleep(0);
    client.setReady(true);
    await sleep(0);
    const config = host.start();
    return { network, host, client, info, config };
  }

  function makeSpectator(network: LoopbackNetwork, info: { sessionId: string } & object, name = 'Zoe') {
    return makeClient(network, info, { name, avatarId: 'green' });
  }

  it('a spectator joins without a seat, is listed in the lobby and may join a started session', async () => {
    const { network, host, client, info } = await setupBattle();
    const spec = makeSpectator(network, info);
    const lobbies: LobbyMessage[] = [];
    host.lobby$.subscribe((l) => lobbies.push(l));
    const welcome = await spec.join('spectator');
    expect(welcome.seat).toBe(-1);
    expect(welcome.spectator).toBeTrue();
    expect(spec.seat).toBe(-1);
    expect(spec.spectator).toBeTrue();
    expect(host.seatList.length).toBe(2); // the spectator took no seat
    const lobby = lobbies.at(-1)!;
    expect(lobby.spectators).toEqual([{ name: 'Zoe', avatarId: 'green', connected: true }]);
    // A spectator joins mid-battle: it is not rejected with "bereits begonnen".
    expect(client.seat).toBe(1);
    await host.close();
    await client.close();
    await spec.close();
  });

  it('a spectator that joins mid-battle gets the start and only a snapshot, no event replay', async () => {
    const { network, host, client, info } = await setupBattle();
    host.snapshotProvider = (seq) => ({ fakeView: true, seq });
    host.sendEvents(1, [
      { seq: 1, call: { m: 'wait', ms: 10 } },
      { seq: 2, call: { m: 'cry', dexId: 6 } },
    ]);
    await sleep(0);

    const spec = makeSpectator(network, info);
    const starts: EngineConfig[] = [];
    const snapshots: SnapshotMessage[] = [];
    const events: EventsMessage[] = [];
    spec.start$.subscribe((c) => starts.push(c));
    spec.snapshot$.subscribe((m) => snapshots.push(m));
    spec.events$.subscribe((m) => events.push(m));
    await spec.join('spectator');
    await sleep(0);

    expect(starts.length).toBe(1);
    expect(starts[0].mode).toBe('pvp-1v1');
    expect(snapshots.length).toBe(1);
    expect(snapshots[0].seq).toBe(2);
    expect(snapshots[0].view).toEqual({ fakeView: true, seq: 2 });
    expect(events).toEqual([]); // watch() replays no event log

    // The spectator's resync (e.g. after switching sides) is answered with a fresh snapshot.
    spec.sendResync();
    await sleep(0);
    expect(snapshots.length).toBe(2);
    expect(snapshots[1].seq).toBe(2);
    // Live events reach the spectator like any seat.
    host.sendEvents(3, [{ seq: 3, call: { m: 'cry', dexId: 9 } }]);
    await sleep(0);
    expect(events.map((m) => m.events.map((e) => e.seq))).toEqual([[3]]);
    await host.close();
    await client.close();
    await spec.close();
  });

  it('live event patches reach the spectator filtered for side "spectator" (both sides revealed-only)', async () => {
    const { network, host, client, info } = await setupBattle();
    const spec = makeSpectator(network, info);
    const specEvents: EventsMessage[] = [];
    const guestEvents: EventsMessage[] = [];
    spec.events$.subscribe((m) => specEvents.push(m));
    client.events$.subscribe((m) => guestEvents.push(m));
    await spec.join('spectator');
    await sleep(0);

    const patch = {
      playerTeam: [{ dexId: 6, name: 'Glurak', maxHp: 300, currentHp: 300, types: ['Fire'], status: {}, boosts: {}, item: 'choiceband' }],
      opponentTeam: [{ dexId: 9, name: 'Turtok', maxHp: 320, currentHp: 320, types: ['Water'], status: {}, boosts: {}, item: 'leftovers' }],
    };
    host.sendEvents(1, [{ seq: 1, call: { m: 'wait', ms: 10 }, patch } as never]);
    await sleep(0);

    // The spectator sees both sides reduced to revealed information.
    const specPatch = specEvents.at(-1)!.events[0] as unknown as { patch: { playerTeam: { item: unknown }[]; opponentTeam: { item: unknown }[] } };
    expect(specPatch.patch.playerTeam[0].item).toBeNull();
    expect(specPatch.patch.opponentTeam[0].item).toBeNull();
    // A seat sees only its foe side filtered; its own side stays complete. The guest plays 'opponent'.
    const guestPatch = guestEvents.at(-1)!.events[0] as unknown as { patch: { playerTeam: { item: unknown }[]; opponentTeam: { item: unknown }[] } };
    expect(guestPatch.patch.playerTeam[0].item).toBeNull();
    expect(guestPatch.patch.opponentTeam[0].item).toBe('leftovers');
    await host.close();
    await client.close();
    await spec.close();
  });

  it('the host never sends a request to a spectator (criterion 4)', async () => {
    const { network, host, client, info } = await setupBattle();
    const spec = makeSpectator(network, info);
    await spec.join('spectator');
    const specRequests: string[] = [];
    const guestRequests: string[] = [];
    spec.requests$.subscribe((m) => specRequests.push(m.request.requestId));
    client.requests$.subscribe((m) => guestRequests.push(m.request.requestId));
    host.sendRequest(1, {
      requestId: 'r1',
      afterSeq: 0,
      kind: 'commands',
      announce: true,
      requests: [{ slot: 'o0', moves: [{ moveId: 'tackle', pp: 35, locked: null }], switches: [], items: [] }],
    });
    await sleep(0);
    expect(guestRequests).toEqual(['r1']);
    expect(specRequests).toEqual([]);
    await host.close();
    await client.close();
    await spec.close();
  });

  it('command, ready, setTeam, rematch and toLobby from a spectator change nothing (criterion 5)', async () => {
    const { network, host, client, info } = await setupBattle();
    const spec = makeSpectator(network, info);
    await spec.join('spectator');
    await sleep(0);
    const before = JSON.stringify(host.seatList.map((s) => [s.name, s.ready, s.connected, s.team?.length]));
    const commands: string[] = [];
    let hostReturns = 0;
    let specReturns = 0;
    let starts = 0;
    host.commands$.subscribe((m) => commands.push(m.requestId));
    host.lobbyReturn$.subscribe(() => hostReturns++);
    spec.lobbyReturn$.subscribe(() => specReturns++);
    client.start$.subscribe(() => starts++);

    spec.setTeam(team); // ignored: no seat, so also no teamRejected
    spec.setReady(true);
    spec.setRematch(true);
    spec.requestLobby(); // a spectator does not send the lobby back
    spec.sendAnswer('r1', { kind: 'forfeit' });
    await sleep(0);

    expect(commands).toEqual([]);
    expect(hostReturns).toBe(0);
    expect(specReturns).toBe(0);
    expect(starts).toBe(0);
    expect(JSON.stringify(host.seatList.map((s) => [s.name, s.ready, s.connected, s.team?.length]))).toBe(before);
    const rejections: string[] = [];
    spec.teamRejected$.subscribe((r) => rejections.push(r));
    expect(rejections).toEqual([]);
    await host.close();
    await client.close();
    await spec.close();
  });

  it('rejects a spectator in tournament and minigame mode, and a 9th spectator (criterion 7)', async () => {
    const { network, host, info } = await setup({ mode: 'tournament', tournament: { ...defaultTournamentConfig(), size: 4 } });
    const spec = makeSpectator(network, info);
    await expectAsync(spec.join('spectator')).toBeRejectedWithError('Zuschauen ist in diesem Modus nicht möglich.');
    await spec.close();
    await host.close();

    const mg = await setup({ mode: 'minigame', minigame: { game: 'dynamo', difficulty: 'normal' } });
    const mgSpec = makeSpectator(mg.network, mg.info);
    await expectAsync(mgSpec.join('spectator')).toBeRejectedWithError('Zuschauen ist in diesem Modus nicht möglich.');
    await mgSpec.close();
    await mg.host.close();
    await mg.client.close();

    const full = await setupBattle();
    const specs: ClientSession[] = [];
    for (let i = 1; i <= MAX_SPECTATORS; i++) {
      const s = makeSpectator(full.network, full.info, `Z${i}`);
      await s.join('spectator');
      specs.push(s);
    }
    const ninth = makeSpectator(full.network, full.info, 'Zu viel');
    await expectAsync(ninth.join('spectator')).toBeRejectedWithError('Keine Zuschauerplätze mehr frei.');
    await ninth.close();
    // A spectator leaving frees its place again.
    await specs[0].close();
    await sleep(0);
    const again = makeSpectator(full.network, full.info, 'Nachrück');
    await expectAsync(again.join('spectator')).toBeResolved();
    await again.close();
    await full.host.close();
    await full.client.close();
    for (const s of specs) await s.close();
  });

  it('the start of a rematch and "Zur Lobby" reach the spectator (criterion 8)', async () => {
    const { network, host, client, info } = await setupBattle();
    const spec = makeSpectator(network, info);
    const starts: EngineConfig[] = [];
    const lobbies: LobbyMessage[] = [];
    let specReturns = 0;
    spec.start$.subscribe((c) => starts.push(c));
    spec.lobby$.subscribe((l) => lobbies.push(l));
    spec.lobbyReturn$.subscribe(() => specReturns++);
    await spec.join('spectator');
    expect(starts.length).toBe(1); // the mid-battle join carried the running start

    host.setLocalRematch(true);
    client.setRematch(true); // a spectator's vote is not needed or counted
    await sleep(0);
    expect(starts.length).toBe(2);
    expect(starts[1].seed).not.toBe(starts[0].seed);

    client.requestLobby();
    await sleep(0);
    expect(specReturns).toBe(1);
    const lobby = lobbies.at(-1)!;
    expect(lobby.spectators?.map((s) => s.name)).toEqual(['Zoe']); // still a spectator in the lobby
    expect(lobby.seats.every((s) => !s.ready)).toBeTrue();
    await host.close();
    await client.close();
    await spec.close();
  });

  it('a spectator dropping out does not end the battle; a seat dropping does (criterion 6)', async () => {
    const { network, host, client, info, config } = await setupBattle();
    const link = new BattleLink(host, config, 0);
    const spec = makeSpectator(network, info);
    await spec.join('spectator');

    let lost = 0;
    link.lost$.subscribe(() => lost++);
    // The spectator leaves mid-battle: no forfeit, the battle goes on.
    await spec.close();
    await sleep(20); // the leave message and the transport's lost event may both arrive
    expect(lost).toBe(0);
    expect(host.seatList.find((s) => s.seat === 1)!.connected).toBeTrue();

    // The playing guest is lost: the battle link reports it (the event fires while close() runs).
    await client.close();
    await sleep(0);
    expect(lost).toBe(1);
    link.dispose();
    await host.close();
  });

  it('a dropped spectator rejoins on its own as a spectator and watches on (criterion 11)', async () => {
    const { network, host, info } = await setupBattle();
    host.snapshotProvider = (seq) => ({ fakeView: true, seq });
    const specTransport = new LoopbackTransport(network);
    const spec = makeClient(network, info, { name: 'Zoe', avatarId: 'green', transport: specTransport, reconnectRetryMs: 10 });
    const lobbies: LobbyMessage[] = [];
    const snapshots: SnapshotMessage[] = [];
    host.lobby$.subscribe((l) => lobbies.push(l));
    spec.snapshot$.subscribe((m) => snapshots.push(m));
    await spec.join('spectator');
    expect(lobbies.at(-1)!.spectators?.map((s) => s.name)).toEqual(['Zoe']);
    expect(snapshots.length).toBe(1); // the mid-battle join carried the snapshot

    // The connection drops; the host removes the spectator right away, the battle goes on.
    specTransport.drop();
    await sleep(150); // the reconnect loop (retry every 10 ms) rejoins at once
    // The drop emptied the roster (there is no seat to hold), the rejoin is a spectator again.
    expect(lobbies.some((l) => (l.spectators ?? []).length === 0)).toBeTrue();
    expect(spec.spectator).toBeTrue();
    expect(spec.seat).toBe(-1);
    expect(host.seatList.length).toBe(2); // it never took a seat
    expect(lobbies.at(-1)!.spectators?.map((s) => s.name)).toEqual(['Zoe']);
    expect(snapshots.length).toBe(2); // the rejoin carries the running battle's snapshot again
    expect(snapshots[1].view).toEqual({ fakeView: true, seq: 0 });
    await host.close();
    await spec.close();
  });
});
