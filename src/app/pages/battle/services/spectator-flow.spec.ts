import { TestBed } from '@angular/core/testing';
import { ActivatedRoute } from '@angular/router';
import { Subscription } from 'rxjs';
import {
  provideTranslateLoader,
  provideTranslateService,
  TranslateNoOpLoader,
} from '@ngx-translate/core';
import { BattleEvent, BattleView, EngineConfig } from '../../../core/battle/engine/events';
import { EventPlayer } from '../../../core/battle/engine/event-player';
import { Perspective } from '../../../core/battle/engine/perspective';
import { BattlePresenter } from '../../../core/battle/engine/presenter';
import { L, LogLine } from '../../../core/battle/log-line';
import { Move } from '../../../core/models/move.model';
import { TeamPokemon } from '../../../core/models/team.model';
import { BattleLink } from '../../../core/multiplayer/battle-link';
import { ClientSession } from '../../../core/multiplayer/client-session';
import { SessionInfo } from '../../../core/multiplayer/transport';
import { HostSession } from '../../../core/multiplayer/session';
import { LoopbackNetwork, LoopbackTransport } from '../../../core/multiplayer/loopback-transport';
import { BATTLE_PRESENTER } from './dom-presenter.service';
import { BattleStateService } from './battle-state.service';
import { SpectatorFlow } from './spectator-flow';

const APP = '1.0.0';
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const legalMoves = async (speciesId: string) =>
  speciesId === 'charizard' ? ['tackle', 'flamethrower'] : ['tackle'];

const team: TeamPokemon[] = [
  {
    speciesNum: 6,
    speciesId: 'charizard',
    name: 'Glurak',
    types: ['Fire', 'Flying'],
    moves: ['flamethrower', 'tackle'],
    item: 'leftovers',
  },
];

/** A presenter whose `wait` blocks until the test releases it. */
class GatedPresenter implements BattlePresenter {
  private waiters: (() => void)[] = [];
  /** How many wait calls came in so far (each is one presenter call). */
  waitCount = 0;

  wait(): Promise<void> {
    this.waitCount++;
    return new Promise((resolve) => this.waiters.push(resolve));
  }

  /** Let every blocked wait finish (once; new waits block again). */
  release(): void {
    const done = this.waiters;
    this.waiters = [];
    done.forEach((resolve) => resolve());
  }

  moveSound(): void {}
  hitSound(): void {}
  cry(): void {}
  stopMusic(): void {}
  async playMove(): Promise<void> {}
  async hitFlash(): Promise<void> {}
  async dodge(): Promise<void> {}
  async blownAway(): Promise<void> {}
  async protect(): Promise<void> {}
  async guard(): Promise<void> {}
  async blocked(): Promise<void> {}
  async useItem(): Promise<void> {}
  async substitute(_slot: unknown, swap: () => void): Promise<void> {
    swap();
  }
  async substituteFade(_slot: unknown, swap: () => void): Promise<void> {
    swap();
  }
  hide(): void {}
  async prepareSendOut(): Promise<void> {}
  async sendOut(): Promise<void> {}
  async recall(): Promise<void> {}
  async faint(): Promise<void> {}
}

/** The host's snapshot of the 'main' battle at `seq`. */
const snapshot = (log: LogLine): unknown => ({
  phase: 'fight',
  outcome: null,
  log,
  playerTeam: [{ dexId: 0, name: 'HostMon', currentHp: 50, maxHp: 100 }],
  opponentTeam: [{ dexId: 0, name: 'GastMon', currentHp: 40, maxHp: 90 }],
  activePlayer: [0],
  activeOpponent: [0],
});

/** A started 1 vs 1 battle between host and guest over loopback. */
async function startedBattle() {
  const network = new LoopbackNetwork();
  const host = new HostSession({
    transport: new LoopbackTransport(network),
    role: 'host',
    name: 'Host',
    avatarId: 'red',
    appVersion: APP,
    legalMoves,
    format: 'singles',
    maxSeats: 2,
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
  await host.setLocalTeam(team);
  client.setTeam(team);
  await sleep(0);
  client.setReady(true);
  await sleep(0);
  const config = host.start();
  host.snapshotProvider = () => snapshot(L('battle.log.bothReset'));
  return { network, host, client, info, config };
}

describe('SpectatorFlow', () => {
  let flow: SpectatorFlow;
  let state: BattleStateService;
  let presenter: GatedPresenter;

  beforeEach(() => {
    presenter = new GatedPresenter();
    TestBed.configureTestingModule({
      providers: [
        provideTranslateService({ loader: provideTranslateLoader(TranslateNoOpLoader) }),
        SpectatorFlow,
        BattleStateService,
        { provide: BATTLE_PRESENTER, useValue: presenter },
        { provide: ActivatedRoute, useValue: { snapshot: { data: {} } } },
      ],
    });
    flow = TestBed.inject(SpectatorFlow);
    state = TestBed.inject(BattleStateService);
  });

  /** A spectator joined mid-battle, plus its link handed to the flow. */
  async function spectate(network: LoopbackNetwork, info: SessionInfo, config: EngineConfig) {
    const spec = new ClientSession({
      transport: new LoopbackTransport(network),
      role: 'client',
      name: 'Zoe',
      avatarId: 'green',
      appVersion: APP,
      target: info,
    });
    // The link subscribes before the join, so it catches the mid-battle start
    // and snapshot (the real SessionService builds it the same way).
    const link = new BattleLink(spec, config, -1, undefined, { spectator: true });
    const lost: number[] = [];
    flow.start(link, () => lost.push(1));
    await spec.join('spectator');
    await sleep(0);
    return { spec, link, lost };
  }

  it('replays from the snapshot; the watched side reads like the host side', async () => {
    const { network, host, info, config } = await startedBattle();
    const { spec, link } = await spectate(network, info, config);

    expect(flow.watched()).toBe('Host');
    expect(flow.other()).toBe('Gast');
    expect(flow.canSwitch()).toBeTrue();
    expect(state.playerTeam()[0].name).toBe('HostMon'); // no mirroring on the host side
    expect(state.opponentTeam()[0].name).toBe('GastMon');

    host.sendEvents(1, [{ seq: 1, call: null, patch: { log: L('battle.log.forfeit') } }]);
    await sleep(0);
    const line = state.log() as { key: string; params: Record<string, unknown> };
    expect(line.key).toBe('battle.log.forfeitOther'); // told in third person
    expect(line.params['npc']).toBe('Host');

    expect(flow.result('win')).toEqual(L('battle.result.spectator', { name: 'Host' }));
    expect(flow.result('loss')).toEqual(L('battle.result.spectator', { name: 'Gast' }));
    expect(flow.result(null)).toBeNull();

    await host.close();
    await spec.close();
    expect(link.spectator).toBeTrue();
  });

  it('switching sides mirrors the view; the old player stops for good', async () => {
    const { network, host, info, config } = await startedBattle();
    const { spec, link } = await spectate(network, info, config);

    // Event 1 blocks the player in its (gated) wait; 2 and 3 stay queued.
    const logOf = (npc: string) => L('battle.log.npcFainted', { npc });
    host.sendEvents(1, [{ seq: 1, patch: { log: logOf('A') }, call: { m: 'wait', ms: 10 } }]);
    await sleep(0);
    host.sendEvents(2, [{ seq: 2, patch: { log: logOf('B') }, call: { m: 'wait', ms: 10 } }]);
    host.sendEvents(3, [{ seq: 3, call: null, patch: { log: logOf('C') } }]);
    await sleep(0);
    expect((state.log() as { key: string; params: Record<string, unknown> }).params['npc']).toBe('A');
    expect(presenter.waitCount).toBe(1); // the old player blocks in event 1's wait

    // A resync buffers a snapshot at seq 3: on the side switch the new player
    // is reset to it first, so the buffered events 1-3 replay without a
    // single presenter call.
    link.resync();
    await sleep(0);

    flow.switchSide();
    await sleep(0); // the resync snapshot (seq 3) resets the new player
    expect(presenter.waitCount).toBe(1); // no presenter call for events ≤ the snapshot

    expect(flow.watched()).toBe('Gast');
    expect(flow.other()).toBe('Host');
    expect(state.playerTeam()[0].name).toBe('GastMon'); // mirrored to the guest side
    expect(state.opponentTeam()[0].name).toBe('HostMon');
    expect(state.npcName()).toBe('Host');
    expect((state.log() as { key: string }).key).toBe('battle.log.bothReset');

    // The old player's blocked wait may finish …
    presenter.release();
    await sleep(0);
    // … but its queued events never reach the state (patches retired) and its
    // presenter freezes on the first call after the retire.
    expect((state.log() as { key: string }).key).toBe('battle.log.bothReset');
    expect(state.playerTeam()[0].name).toBe('GastMon');
    expect(presenter.waitCount).toBe(1);

    // Only the new player advances from here on: a host-side forfeit reads
    // "Host hat aufgegeben." from the watched (guest) side.
    host.sendEvents(4, [{ seq: 4, call: null, patch: { log: L('battle.log.forfeit') } }]);
    await sleep(0);
    expect(state.log()).toEqual(L('battle.log.forfeitOther', { npc: 'Host' }));
    presenter.release();
    await sleep(0);
    expect(state.log()).toEqual(L('battle.log.forfeitOther', { npc: 'Host' }));

    await host.close();
    await spec.close();
  });

  it('a lost host ends the spectator battle like a guest one', async () => {
    const { network, host, info, config } = await startedBattle();
    const { spec, lost } = await spectate(network, info, config);
    await host.close();
    await sleep(50);
    expect(lost.length).toBe(1);
    await spec.close();
  });

  it('replays events that buffered while the battle page loaded, after the snapshot', async () => {
    const { network, host, info, config } = await startedBattle();
    const spec = new ClientSession({
      transport: new LoopbackTransport(network),
      role: 'client',
      name: 'Zoe',
      avatarId: 'green',
      appVersion: APP,
      target: info,
    });
    // The link exists (SessionService.bind builds it) before the battle page
    // subscribes it, so everything the host sends in between buffers.
    const link = new BattleLink(spec, config, -1, undefined, { spectator: true });

    // The host plays two turns before Zoe joins: her join snapshot is at seq 2.
    const logOf = (npc: string) => L('battle.log.npcFainted', { npc });
    host.sendEvents(1, [{ seq: 1, call: null, patch: { log: logOf('A') } }]);
    host.sendEvents(2, [{ seq: 2, call: null, patch: { log: logOf('B') } }]);
    await sleep(0);

    await spec.join('spectator'); // start plus snapshot(2) buffer in the link
    await sleep(0);
    // The host plays on while Zoe's battle page is still loading: seq 3 and 4 buffer too.
    host.sendEvents(3, [{ seq: 3, patch: { log: logOf('C') }, call: { m: 'wait', ms: 10 } }]);
    host.sendEvents(4, [{ seq: 4, call: null, patch: { log: logOf('D') } }]);
    await sleep(0);

    flow.start(link, () => undefined); // the page subscribes: the buffered snapshot first, then the events
    await sleep(0);

    // The snapshot state shows (nothing of the void before it), then event 3
    // replays (its wait blocks in the gate); events 1 and 2 are part of the
    // snapshot and never replay.
    expect(state.playerTeam()[0].name).toBe('HostMon');
    expect((state.log() as { params: Record<string, unknown> }).params['npc']).toBe('C');
    expect(presenter.waitCount).toBe(1);

    presenter.release(); // event 3 finishes, event 4 plays
    await sleep(0);
    expect((state.log() as { params: Record<string, unknown> }).params['npc']).toBe('D');

    await host.close();
    await spec.close();
  });
});

describe('BattleLink buffered replay (guest reconnect)', () => {
  let state: BattleStateService;
  let presenter: GatedPresenter;

  beforeEach(() => {
    presenter = new GatedPresenter();
    TestBed.configureTestingModule({
      providers: [
        provideTranslateService({ loader: provideTranslateLoader(TranslateNoOpLoader) }),
        BattleStateService,
        { provide: BATTLE_PRESENTER, useValue: presenter },
        { provide: ActivatedRoute, useValue: { snapshot: { data: {} } } },
      ],
    });
    state = TestBed.inject(BattleStateService);
  });

  it('a reloaded guest ends at the newest event: snapshot first, then the buffered ones', async () => {
    const { host, client, config } = await startedBattle();
    // Neutral lines: the guest's perspective passes them through unchanged.
    const event = (seq: number, key: string, wait = false): BattleEvent => ({
      seq,
      call: wait ? { m: 'wait', ms: 10 } : null,
      patch: { log: L(key) },
    });

    // Two turns pass; the guest's page is gone, so its device acked nothing.
    host.sendEvents(1, [event(1, 'battle.log.missed')]);
    host.sendEvents(2, [event(2, 'battle.log.crit')]);
    await sleep(0);

    // The guest comes back: the rebuilt link exists (SessionService.bind)
    // before the battle page subscribes it, and the host's catch-up — the
    // snapshot at the current seq plus the missed event log — buffers in it.
    const link = new BattleLink(client, config, 1);
    const guestPeer = host.seatList.find((s) => s.seat === 1)!.peer!;
    host.sendSnapshot(guestPeer, snapshot(L('battle.log.bothReset'))); // seq 2
    host.sendEvents(0, [event(1, 'battle.log.missed'), event(2, 'battle.log.crit')]); // the missed log, replayed
    await sleep(0);
    // The host plays on while the guest's battle page is still loading.
    host.sendEvents(3, [event(3, 'battle.log.hit', true)]);
    host.sendEvents(4, [event(4, 'battle.log.evaded')]);
    await sleep(0);

    // The battle page subscribes in the mirror's order: the buffered snapshot
    // resets first, the buffered events replay after it.
    const subs = new Subscription();
    const player = new EventPlayer(
      state,
      presenter,
      new Perspective(link.me.side, () => state.npcName()),
      () => undefined,
    );
    subs.add(link.snapshots$.subscribe((m) => player.reset(m.view as BattleView, m.seq)));
    subs.add(link.events$.subscribe((e) => player.push(e)));

    // The snapshot state shows (mirrored to the guest side), the missed
    // events 1-2 never replay, event 3 plays and blocks in its wait.
    expect(state.playerTeam()[0].name).toBe('GastMon');
    expect(state.log()).toEqual(L('battle.log.hit'));
    expect(presenter.waitCount).toBe(1);

    presenter.release(); // event 3 finishes, event 4 plays
    await sleep(0);
    expect(state.log()).toEqual(L('battle.log.evaded'));

    subs.unsubscribe();
    link.dispose();
    await host.close();
    await client.close();
  });
});
