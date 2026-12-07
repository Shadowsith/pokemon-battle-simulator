import { firstValueFrom } from 'rxjs';
import { DynamoGame, DynamoView } from '../minigames/dynamo/dynamo-game';
import { DYNAMO } from '../minigames/dynamo/dynamo-config';
import { minigameById, multiplayerSetup } from '../minigames/minigame-registry';
import { MinigameEventPlayer } from '../minigames/minigame-event-player';
import { MinigameSession } from '../minigames/minigame-session';
import { MinigameEvent, MinigameResult, MinigameViewBase } from '../minigames/minigame-types';
import { FanOutMinigameSink, MinigameSink } from '../minigames/minigame-sink';
import { LocalSeat, NpcSeat, SeatController } from '../minigames/seat-controller';
import { RemoteSeat } from '../minigames/remote-seat';
import { BroadcastMinigameSink, MinigameLink } from './minigame-link';
import { LoopbackNetwork, LoopbackTransport } from './loopback-transport';
import { LobbyMessage } from './protocol';
import { HostSession } from './session';
import { ClientSession } from './client-session';

const APP = '1.0.0';

/**
 * Minigames over a session (docs/minigames-concept.md, section 7): the host
 * simulates and streams every step, the guest renders the frames and sends
 * its button presses. Same transport setup as session.spec.ts.
 */
async function setup() {
  const network = new LoopbackNetwork();
  const host = new HostSession({
    transport: new LoopbackTransport(network),
    role: 'host',
    name: 'Host',
    avatarId: 'red',
    appVersion: APP,
    mode: 'minigame',
    format: 'singles',
    minigame: { game: 'dynamo', difficulty: 'normal' },
  });
  const info = await host.open();
  const client = new ClientSession({
    transport: new LoopbackTransport(network),
    role: 'client',
    name: 'Gast',
    avatarId: 'blue',
    appVersion: APP,
    target: info,
  });
  await client.join();
  return { network, host, client, info };
}

/** A sink that records what it was given. */
class RecordingSink implements MinigameSink {
  readonly events: MinigameEvent[] = [];
  handle(events: MinigameEvent[], _step: number): void {
    this.events.push(...events);
  }
}

/** Both devices' play-page halves, wired to their links. */
function openRound(hostLink: MinigameLink, guestLink: MinigameLink) {
  const def = minigameById(hostLink.start.game)!;
  const game = def.create(multiplayerSetup(hostLink.start));
  const hostSeat = new LocalSeat(hostLink.mySlot);
  const remoteSeat = new RemoteSeat(guestLink.mySlot);
  const seats: SeatController[] = hostLink.start.seats.map((s) => {
    if (s.slot === hostLink.mySlot) return hostSeat;
    if (s.kind === 'remote') return remoteSeat;
    return new NpcSeat(def.createNpc(s.slot, hostLink.start.difficulty, hostLink.start.seed));
  });
  const guestSink = new RecordingSink();
  const guestView: { current: MinigameViewBase | null } = { current: null };
  const guest = new MinigameEventPlayer(guestSink);
  guestLink.frames$.subscribe((frame) => guest.apply(frame, (v) => (guestView.current = v as MinigameViewBase)));
  let guestResults: MinigameResult[] | null = null;
  guestLink.end$.subscribe((r) => (guestResults = r));
  hostLink.inputs$.subscribe(({ inputs }) => remoteSeat.handle(inputs));

  const broadcast = new BroadcastMinigameSink(
    (step, events, view) => hostLink.sendFrame(step, events, view),
    (slot) => game.view(slot),
    guestLink.mySlot,
  );
  const hostSink = new RecordingSink();
  const session = new MinigameSession(game, seats, new FanOutMinigameSink([hostSink, broadcast]));
  return { def, game: game as DynamoGame, hostSeat, remoteSeat, session, hostSink, guestSink, guestView, guestResults: () => guestResults };
}

describe('minigames over a session', () => {
  it('a minigame lobby carries the game and both species picks', async () => {
    const { host, client } = await setup();
    const lobbies: LobbyMessage[] = [];
    client.lobby$.subscribe((l) => lobbies.push(l));
    host.setLocalReady(true);
    host.setLocalMgPick(25);
    client.sendMgPick(81);
    const last = lobbies.at(-1)!;
    expect(last.mode).toBe('minigame');
    expect(last.game).toBe('dynamo');
    expect(last.seats.map((s) => s.species)).toEqual([25, 81]);
  });

  it('startMinigame sends the lanes; the guest renders the frames and its taps score', async () => {
    const { host, client } = await setup();
    host.setLocalMgPick(25);
    client.sendMgPick(81);
    const config$ = firstValueFrom(client.mgStart$);
    host.startMinigame();
    const config = await config$;
    expect(config).not.toBeNull();
    expect(config!.game).toBe('dynamo');
    expect(config!.seats.map((s) => s.kind)).toEqual(['local', 'remote', 'npc', 'npc']);
    expect(config!.seats.map((s) => s.species)).toEqual(jasmine.arrayWithExactContents([25, 81, jasmine.any(Number), jasmine.any(Number)]));

    const hostLink = new MinigameLink(host, config!, 0);
    const guestLink = new MinigameLink(client, config!, 1);
    expect(guestLink.mySlot).toBe(1);
    const round = openRound(hostLink, guestLink);

    // The guest taps steadily; the host's own seat taps too, then stops.
    for (let step = 0; step < 600 && !round.session.finished; step++) {
      if (step % 3 === 0) client.sendMgInput([{ button: DYNAMO.button, kind: 'down' }, { button: DYNAMO.button, kind: 'up' }]);
      if (step % 2 === 0) round.hostSeat.press(DYNAMO.button);
      else round.hostSeat.release(DYNAMO.button);
      round.session.stepOnce();
    }
    round.session.runToEnd();

    const guestV = round.guestView.current as DynamoView;
    expect(guestV.finished).toBe(true);
    expect(guestV.viewer).toBe(1);
    // The guest's taps arrived and scored (leak keeps it below the theoretical maximum).
    expect(guestV.seats.find((s) => s.slot === 1)!.score).toBeGreaterThan(0);
    // The host's frames also played the round on the guest (some lamp events).
    expect(round.guestSink.events.some((e) => e.kind === 'lampUp' || e.kind === 'topLamp')).toBe(true);

    // The host ends the round; the guest gets the same ranking.
    const results = round.game.results();
    hostLink.sendEnd(results);
    await Promise.resolve();
    expect(round.guestResults()).toEqual(results);
    hostLink.dispose();
    guestLink.dispose();
  });

  it('a rematch votes a fresh round: new seed, same lobby picks', async () => {
    const { host, client } = await setup();
    host.setLocalMgPick(25);
    client.sendMgPick(81);
    const first = host.startMinigame();
    expect(first.game).toBe('dynamo');
    const second$ = firstValueFrom(host.mgStart$);
    host.setLocalRematch(true);
    client.setRematch(true);
    const second = await second$;
    expect(second.seed).not.toBe(first.seed);
    // The lobby picks stay; the NPC lanes are re-rolled with the new seed.
    expect(second.seats.slice(0, 2).map((s) => s.species)).toEqual(first.seats.slice(0, 2).map((s) => s.species));
    expect(second.seats.slice(2).map((s) => s.kind)).toEqual(['npc', 'npc']);
  });

  it('a lost guest lane can be taken over mid-round (MinigameSession.replaceSeat)', async () => {
    const { host, client } = await setup();
    host.setLocalMgPick(25);
    client.sendMgPick(81);
    const config$ = firstValueFrom(client.mgStart$);
    host.startMinigame();
    const config = await config$;
    const hostLink = new MinigameLink(host, config, 0);
    const guestLink = new MinigameLink(client, config, 1);
    const round = openRound(hostLink, guestLink);

    // A few steps with an idle guest lane.
    for (let i = 0; i < 10; i++) round.session.stepOnce();
    expect(round.game.taps(1)).toBe(0);

    // The guest is gone for good: its lane becomes a mashing seat.
    class MashingSeat extends SeatController {
      readonly kind = 'npc' as const;
      poll(_view: MinigameViewBase, step: number) {
        return [{ slot: this.slot, button: DYNAMO.button, kind: 'down' as const, step }];
      }
    }
    round.session.replaceSeat(1, new MashingSeat(1));
    for (let i = 0; i < 60; i++) round.session.stepOnce();
    expect(round.game.taps(1)).toBeGreaterThan(0);
    hostLink.dispose();
    guestLink.dispose();
  });
});
