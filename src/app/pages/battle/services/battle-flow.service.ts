import { Injectable, effect, inject, signal, untracked } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { Subscription } from 'rxjs';
import { Side, Slot, SlotPos } from '../../../core/battle/battle-format';
import { BattleEngine } from '../../../core/battle/engine/battle-engine';
import { BroadcastPresenter, FanOutPresenter } from '../../../core/battle/engine/broadcast-presenter';
import { EventPlayer } from '../../../core/battle/engine/event-player';
import { BattleView, WireAnswer, WireRequest, isCoopMode, isTeamMode } from '../../../core/battle/engine/events';
import { viewOf } from '../../../core/battle/engine/battle-view';
import { SideController } from '../../../core/battle/engine/controller';
import { NpcController } from '../../../core/battle/engine/npc-controller';
import { Perspective } from '../../../core/battle/engine/perspective';
import { RemoteController, answerRequest } from '../../../core/battle/engine/remote-controller';
import { MoveResolver } from '../../../core/battle/engine/resolver/move-resolver';
import { SplitController } from '../../../core/battle/engine/split-controller';
import { L } from '../../../core/battle/log-line';
import { MOVE_LIBRARY, Move } from '../../../core/models/move.model';
import { BattleLink } from '../../../core/multiplayer/battle-link';
import { SessionService } from '../../../core/multiplayer/session.service';
import { teamName } from '../../../core/multiplayer/start-config';
import { TeamSeats } from '../../../core/multiplayer/team-seats';
import { DamageCalcService } from '../../../core/services/damage-calc.service';
import { GameNameService } from '../../../core/services/game-name.service';
import { StatChangeService } from '../../../core/services/stat-change.service';
import { StatusService } from '../../../core/services/status.service';
import { BattleStatsService } from '../../../core/services/battle-stats.service';
import { TeamService } from '../../../core/services/team.service';
import { ReplayStoreService } from '../../../core/services/replay-store.service';
import { ReplayRecorder } from '../../../core/replay/replay-recorder';
import { ReplayViewer } from '../../../core/replay/replay.model';
import type { SavedReplay } from '../../../core/replay/replay.model';
import { StatsRecordingPresenter, type StatsContext } from '../../../core/stats/battle-stats-recorder';
import { BattleSetupService, BATTLE_INTRO_MS } from './battle-setup.service';
import { BATTLE_PRESENTER } from './dom-presenter.service';
import { BattleStateService } from './battle-state.service';
import { LocalController } from './local-controller.service';
import { SpectatorFlow } from './spectator-flow';
import { ReplayFlow } from './replay-flow';

/**
 * The battle page's side of a battle: sets it up, shows the VS intro, then
 * hands the fight over and tidies the menu once it is decided.
 *
 * - Single player: the {@link BattleEngine} runs here, the player through
 *   the menu, the NPC through the AI.
 * - Multiplayer host: the same, but the guest's part is a
 *   {@link RemoteController} (PvP: the other side; coop: position 1 of the
 *   player's side, through a {@link SplitController}, against the NPC) and
 *   every presenter call also goes to the guest.
 * - Multiplayer guest: no engine; an {@link EventPlayer} replays the host's
 *   events and the host's questions go to the menu.
 */
@Injectable()
export class BattleFlowService {
  private readonly state = inject(BattleStateService);
  private readonly dom = inject(BATTLE_PRESENTER);
  private readonly setup = inject(BattleSetupService);
  private readonly local = inject(LocalController);
  private readonly spectator = inject(SpectatorFlow);
  private readonly session = inject(SessionService);
  private readonly gn = inject(GameNameService);
  private readonly battleStats = inject(BattleStatsService);
  private readonly teams = inject(TeamService);
  /** The screen's presenter, counting the local statistics of each battle on the way. */
  private readonly shown = new StatsRecordingPresenter(this.dom, this.state);

  engine!: BattleEngine;

  /** Set in a multiplayer battle. */
  private link: BattleLink | null = null;
  /** Multiplayer host: sends what this screen shows to the guest. */
  private broadcast: BroadcastPresenter | null = null;
  /** Multiplayer host: the guest's side controller, to ask whether it is still deciding. */
  private remote: RemoteController | null = null;
  /** Coop host: the player side split by position (this device / the guest). */
  private split: SplitController | null = null;
  /** 2 vs 2 host: both sides split by position, one controller per player. */
  private team: TeamSeats | null = null;
  /** Coop host: the guest is gone and the AI plays its position (no "waiting" banner then). */
  readonly partnerReplaced = signal(false);
  /** Multiplayer guest: the question the menu is answering right now. */
  private openRequest: string | null = null;
  /**
   * Guest: the latest question and, once given, its answer. After a reconnect the
   * host asks again: a question still in the menu is not opened twice, an answered
   * one gets the same answer again (the first may have been lost in the drop).
   */
  private lastRequest: { id: string; answer: WireAnswer | null } | null = null;
  /** Guest: gave up before the host's question arrived; the next request is answered with the forfeit. */
  private forfeitPending = false;
  private readonly subs = new Subscription();
  /** Subscriptions tied to one battle; replaced on a rematch. */
  private battleSubs = new Subscription();
  private readonly moves = new Map<string, Move | undefined>();
  private introTimer: ReturnType<typeof setTimeout> | null = null;
  /** Guest: the event playback is running (started during the intro, not in beginFight). */
  private mirroring = false;

  private readonly calc = inject(DamageCalcService);
  private readonly statusSvc = inject(StatusService);
  private readonly statSvc = inject(StatChangeService);
  private readonly replays = inject(ReplayStoreService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  /** Replay playback (route `/replays/:id`): plays the recorded events. */
  private readonly replayFlow = inject(ReplayFlow);

  /**
   * This battle's replay recording (concept `docs/replay-concept.md`). Every
   * battle is recorded in memory while it runs; the result screen's
   * "Replay speichern" is the only thing that writes it.
   */
  private readonly recorder = new ReplayRecorder();
  /** Single player only: the recording's broadcast (the engine has no wire here). */
  private recordingBroadcast: BroadcastPresenter | null = null;
  /** The result screen's button turns into "Replay gespeichert ✓" once pressed. */
  readonly replaySaved = signal(false);

  constructor() {
    this.wire();
    // A decided battle goes into the local statistics (host, single player and guest alike).
    effect(() => {
      const outcome = this.state.outcome();
      if (this.state.replay || this.state.phase() !== 'result' || !outcome) return;
      untracked(() => {
        const record = this.shown.end(outcome === 'win');
        if (record) this.battleStats.recordBattle(record);
      });
    });
    // A rematch: the host started a second battle; rebuild the wiring and play it on this page.
    this.subs.add(this.session.rematch$.subscribe(() => void this.onRematch()));
  }

  /** (Re)build the engine and the multiplayer wiring for the current link. */
  private wire(): void {
    this.battleSubs.unsubscribe();
    this.battleSubs = new Subscription();
    this.link = this.setup.rematchLink ?? this.setup.multiplayer;
    this.mirroring = false;
    this.openRequest = null;
    this.lastRequest = null;
    this.forfeitPending = false;
    const host = this.link?.host ? this.link : null;
    const npc = new NpcController(this.state, this.calc, 'opponent', (ms) => this.dom.wait(ms));
    let controllers: Record<Side, SideController> = { player: this.local, opponent: npc };
    this.split = null;
    this.team?.abandonAll();
    this.team = null;
    this.partnerReplaced.set(false);
    if (host && isTeamMode(host.config.mode)) {
      controllers = this.wireTeamHost(host);
    } else if (host) {
      const turnMs = (host.config.turnSeconds ?? 0) * 1000;
      // One tee, no second tracker: the wire's events are the recording.
      const broadcast = new BroadcastPresenter(this.state, (e) => {
        host.sendEvent(e);
        this.recorder.record(e);
      });
      const remote = new RemoteController(
        host.other.side,
        (r) => host.sendRequest(r),
        () => broadcast.settledSeq(),
        () => this.endBy(host.other.side, host.other.name),
        turnMs,
      );
      this.broadcast = broadcast;
      this.remote = remote;
      if (isCoopMode(host.config.mode)) {
        const byPos: SideController[] = [];
        byPos[host.me.pos ?? 0] = this.local;
        byPos[host.other.pos ?? 1] = remote;
        this.split = new SplitController(byPos);
        controllers = { player: this.split, opponent: npc };
      } else {
        controllers = { player: this.local, opponent: remote };
      }
      // A reconnecting guest gets the full view plus the missed events; then the open question goes out again.
      host.setSnapshotProvider(() => viewOf(this.state));
      this.battleSubs.add(host.answers$.subscribe(({ requestId, answer }) => remote.receive(requestId, answer)));
      this.battleSubs.add(host.lost$.subscribe(() => this.guestLost()));
      this.battleSubs.add(host.reattach$.subscribe(() => remote.resendPending()));
    } else {
      this.broadcast = null;
      this.remote = null;
    }
    // The guest counts the turn timer down in its menu.
    this.local.turnMs = (this.link?.config.turnSeconds ?? 0) * 1000;
    // The replay recording rides along wherever the events already flow
    // (concept section 3). Single player gets a broadcast just for the
    // recording; a host tees its wire (below), a guest records in `mirror`,
    // a spectator through the streams its own flow plays. Not the debug
    // battle: its panel changes the state outside the engine.
    this.recordingBroadcast =
      !this.link && !this.state.debug && !this.state.replay
        ? new BroadcastPresenter(this.state, (e) => this.recorder.record(e))
        : null;
    const broadcasts = [this.broadcast, this.recordingBroadcast].filter((b): b is BroadcastPresenter => !!b);
    // A spectator records the events its own flow plays (buffered streams, so
    // subscribing here still sees the whole battle); a guest records in `mirror`.
    if (this.link?.spectator) {
      const link = this.link;
      this.battleSubs.add(link.events$.subscribe((e) => this.recorder.record(e)));
      this.battleSubs.add(
        link.snapshots$.subscribe((m) => this.recorder.snapshot(m.view as BattleView, m.seq)),
      );
    }
    this.engine = new BattleEngine(
      this.state,
      broadcasts.length ? new FanOutPresenter(this.shown, broadcasts) : this.shown,
      controllers,
      this.calc,
      this.statusSvc,
      this.statSvc,
    );
  }

  /**
   * 2 vs 2 host: this device plays its own position, the three guests theirs
   * (one {@link RemoteController} each, split by position on both sides).
   */
  private wireTeamHost(host: BattleLink): Record<Side, SideController> {
    const broadcast = new BroadcastPresenter(this.state, (e) => {
      host.sendEvent(e);
      this.recorder.record(e);
    });
    const team = new TeamSeats({
      config: host.config,
      state: this.state,
      calc: this.calc,
      local: { seat: host.seat, controller: this.local },
      sendRequest: (seat, r) => host.sendRequestTo(seat, r),
      settledSeq: () => broadcast.settledSeq(),
      onForfeit: (seat) => {
        const who = team.seat(seat);
        if (who) this.endBy(who.side, who.name);
      },
      turnMs: (host.config.turnSeconds ?? 0) * 1000,
      pause: (ms) => this.dom.wait(ms),
    });
    this.broadcast = broadcast;
    this.remote = null;
    this.team = team;
    host.setSnapshotProvider(() => viewOf(this.state));
    this.battleSubs.add(host.seatAnswers$.subscribe(({ seat, requestId, answer }) => team.answer(seat, requestId, answer)));
    this.battleSubs.add(host.lostSeat$.subscribe((seat) => this.teamSeatLost(seat)));
    this.battleSubs.add(
      host.reattach$.subscribe((peer) => {
        const seat = host.seatOf(peer);
        if (seat !== null) team.resendPending(seat);
      }),
    );
    return team.controllers;
  }

  /** 2 vs 2 host: a guest is gone for good - the AI plays its position; a team without players is out. */
  private teamSeatLost(seat: number): void {
    const team = this.team;
    if (this.state.phase() !== 'fight' || !team || !this.link) return;
    const who = team.seat(seat);
    const out = team.seatLost(seat);
    if (out) {
      this.engine.forfeit(out);
      this.state.log.set(L('multiplayer.connectionLost', { npc: teamName(this.link.config, out) }));
      this.broadcast?.flush();
      this.finish();
      return;
    }
    if (who?.side === this.link.me.side) this.partnerReplaced.set(true);
    if (who) this.state.setPrompt(L('multiplayer.partnerTakenOver', { name: who.name }));
  }

  /** The host started a rematch: play the new battle on this page. */
  private async onRematch(): Promise<void> {
    if (!this.link) return;
    this.wire();
    await this.startBattle();
  }

  /** Plays out single moves (the debug panel uses it directly). */
  get resolver(): MoveResolver {
    return this.engine.resolver;
  }

  /** Set up a fresh battle and show the VS intro. */
  async startBattle(): Promise<void> {
    if (this.state.replay) return this.startReplay();
    if (this.introTimer) clearTimeout(this.introTimer);
    const introMs = await this.setup.prepare();
    this.shown.begin(this.statsContext());
    this.beginRecording();
    this.introTimer = setTimeout(() => this.beginFight(), introMs);
    // A spectator replays the battle too, minus the questions; a guest starts
    // right away, so it catches up with the host during the intro.
    if (this.link?.spectator) this.spectator.start(this.link, () => this.hostLost());
    else if (this.link && !this.link.host && !this.mirroring) void this.mirror(this.link);
  }

  /**
   * Begin this battle's replay recording (also the rematch's fresh start): the
   * header comes from the prepared battle, the role from the link. The debug
   * battle is never recorded; a spectator's watched side is the side it stood
   * on at the end (it may have switched during the battle).
   */
  private beginRecording(): void {
    this.replaySaved.set(false);
    if (this.state.debug || this.state.replay) {
      this.recorder.discard();
      return;
    }
    const link = this.link;
    const viewer: ReplayViewer = link
      ? link.spectator
        ? { side: link.me.side, seat: null, role: 'spectator', watched: link.watchSide }
        : link.host
          ? { side: link.me.side, seat: link.me.seat, role: 'player' }
          : { side: link.me.side, seat: link.me.seat, role: 'guest' }
      : { side: 'player', seat: null, role: 'player' };
    this.recorder.start(this.setup.replayHeader(viewer));
  }

  /** True while a battle's recording exists (the result screen's save button). */
  get replayRecording(): boolean {
    return this.recorder.recording;
  }

  /**
   * The result screen's "Replay speichern": builds the finished replay from
   * the recording and stores it (IndexedDB). A rematch / "Weiter" afterwards
   * starts a fresh recording; an unsaved one is lost then (the button was
   * visible, so no warning).
   */
  async saveReplay(): Promise<SavedReplay | null> {
    if (this.replaySaved() || !this.replayRecording) return null;
    const s = this.state;
    const saved = this.recorder.build(s.outcome(), {
      player: s.playerTeam().map((m) => m.dexId),
      opponent: s.opponentTeam().map((m) => m.dexId),
    });
    if (!saved) return null;
    await this.replays.save(saved);
    this.replaySaved.set(true);
    return saved;
  }

  /** Stop the intro timer and the music when the page goes away; a multiplayer session ends with it. */
  dispose(): void {
    if (this.introTimer) clearTimeout(this.introTimer);
    this.dom.stopMusic();
    this.replayFlow.dispose();
    this.spectator.dispose();
    this.subs.unsubscribe();
    this.battleSubs.unsubscribe();
    // A tournament final hands back to the hub, which keeps the session (and the bracket) alive;
    // "Zur Lobby" keeps it too (the lobby is open again).
    if (this.link && !this.link.config.tournament && this.session.phase() !== 'lobby') void this.session.leave();
  }

  /**
   * Replay playback (route `/replays/:id`): the `ReplayFlow` sets the page up
   * from the recording's header and plays the recorded events; nothing of
   * the battle wiring (engine, controllers, recorder) runs here.
   */
  private async startReplay(): Promise<void> {
    if (this.introTimer) clearTimeout(this.introTimer);
    const id = this.route.snapshot.paramMap.get('id') ?? '';
    const started = await this.replayFlow.start(id);
    if (!started) {
      void this.router.navigateByUrl('/replays');
      return;
    }
    this.introTimer = setTimeout(() => void this.beginFight(), BATTLE_INTRO_MS);
  }

  /** The result screen's "Nochmal ansehen": the intro shows, then it replays. */
  restartReplay(): void {
    this.replayFlow.restart();
  }

  /** Dismiss the intro and fight it out. */
  async beginFight(): Promise<void> {
    const s = this.state;
    if (this.introTimer) {
      clearTimeout(this.introTimer);
      this.introTimer = null;
    }
    if (s.phase() !== 'intro') return;

    if (s.replay) {
      s.phase.set('fight');
      this.replayFlow.beginFight();
      return;
    }

    s.isAnimating.set(true);
    s.phase.set('fight');
    if (this.link) this.local.waitingPrompt = L('battle.log.waitingFor', { npc: this.waitingName(this.link) });
    if (this.link && !this.link.host) {
      if (this.link.spectator) this.spectator.start(this.link, () => this.hostLost()); // idempotent
      else if (!this.mirroring) void this.mirror(this.link); // playback normally already runs since startBattle
    } else {
      if (this.setup.opponentRoll) await this.setup.opponentRoll; // the NPC party must be rolled before send-out
      await this.engine.run();
      this.broadcast?.flush(); // the result itself is no presenter call
    }
    if (s.phase() === 'result') this.finish();
  }

  /**
   * What the statistics file this battle under; null = not counted (debug
   * battle, spectator, minigame).
   */
  private statsContext(): StatsContext | null {
    const link = this.link;
    if (this.state.debug || link?.spectator) return null;
    if (!link) {
      const team = this.teams.activeTeam();
      const challenge = this.setup.tournament ? 'tournament' : (this.setup.challenge?.svc.statsKey() ?? null);
      return { kind: 'npc', team: team && { id: team.id, name: team.name }, challenge, myPos: null };
    }
    const { config } = link;
    const multi = isCoopMode(config.mode) || isTeamMode(config.mode);
    return {
      kind: isCoopMode(config.mode) ? 'npc' : 'pvp',
      team: this.multiplayerTeam(config.teams[link.me.seat] ?? []),
      challenge: config.run ? config.run.challenge : config.tournament ? 'tournament' : null,
      myPos: multi ? (link.me.pos ?? 0) : null,
    };
  }

  /** The saved team a multiplayer party came from (same species in the same order), else the active team. */
  private multiplayerTeam(party: readonly { speciesNum: number }[]): { id: string; name: string } | null {
    const species = party.map((m) => m.speciesNum).join(',');
    const team =
      this.teams.teams().find((t) => t.pokemon.map((m) => m.speciesNum).join(',') === species) ??
      this.teams.activeTeam();
    return team && { id: team.id, name: team.name };
  }

  /** Who the menu waits for: the other trainer, or in 2 vs 2 every other player. */
  private waitingName(link: BattleLink): string {
    if (!isTeamMode(link.config.mode) || link.spectator) return link.other.name;
    return link.others.map((s) => s.name).join(', ');
  }

  /** Multiplayer host: true while the turn waits for the guest's answer, so the host may still forfeit. */
  waitingForGuest(): boolean {
    return !!this.remote?.waiting || !!this.team?.waiting;
  }

  /** The player gives up: the battle is lost on the spot (a guest asks the host to end it). */
  forfeit(): void {
    if (this.link?.spectator) return; // a spectator never decides anything
    if (this.link && !this.link.host) {
      if (this.openRequest) this.link.answer(this.openRequest, { kind: 'forfeit' });
      else this.forfeitPending = true;
      this.openRequest = null;
      this.local.cancel();
      this.state.menuState.set('main');
      this.state.isAnimating.set(true); // the result comes back from the host
      return;
    }
    this.endBy('player');
  }

  /** A voluntary switch (debug panel). */
  switchSlot(slot: Slot, to: number): Promise<void> {
    return this.engine.switchSlot(slot, to);
  }

  /** Switches a move asked for (debug panel). */
  switchOutsAfterMove(): Promise<void> {
    return this.engine.switchOutsAfterMove();
  }

  /**
   * `side` gives up (the player here, or the guest through its answer). A coop
   * partner standing on this device's side is named: "X hat aufgegeben."
   */
  private endBy(side: Side, by?: string): void {
    if (this.state.phase() !== 'fight') return;
    this.engine.forfeit(side);
    if (by && side === 'player' && this.link && isCoopMode(this.link.config.mode)) {
      this.state.log.set(L('battle.log.forfeitOther', { npc: by }));
    }
    // 2 vs 2: one player gives up for the whole team; every device names them.
    if (this.link && isTeamMode(this.link.config.mode)) {
      this.state.log.set(L('battle.log.forfeitBy', { name: by ?? this.link.me.name }));
    }
    this.team?.abandonAll();
    this.broadcast?.flush();
    this.finish();
  }

  /** Host: the guest stopped answering - PvP: it loses the battle; coop: the AI takes over its position. */
  private guestLost(): void {
    if (this.state.phase() !== 'fight' || !this.link) return;
    if (this.split && this.remote) {
      this.split.replace(
        (this.link.other.pos ?? 1) as SlotPos,
        new NpcController(this.state, this.calc, 'player', (ms) => this.dom.wait(ms)),
      );
      this.remote.abandon();
      this.partnerReplaced.set(true);
      this.state.setPrompt(L('multiplayer.partnerTakenOver', { name: this.link.other.name }));
      return;
    }
    this.engine.forfeit(this.link.other.side);
    this.state.log.set(L('multiplayer.connectionLost', { npc: this.state.npcName() }));
    this.finish();
  }

  /** Guest: the host is gone - the battle ends without a result. */
  private hostLost(): void {
    const s = this.state;
    if (s.phase() === 'result') return;
    s.outcome.set(null);
    s.log.set(L('multiplayer.connectionLost', { npc: s.npcName() }));
    s.phase.set('result');
    this.finish();
  }

  /** Guest: replay the host's battle until it is decided. */
  private async mirror(link: BattleLink): Promise<void> {
    this.mirroring = true;
    const coop = isCoopMode(link.config.mode);
    const team = isTeamMode(link.config.mode);
    const partner = coop ? () => link.other.name : team ? () => link.partner?.name ?? '' : null;
    const view = new Perspective(link.me.side, () => this.state.npcName(), partner);
    const player = new EventPlayer(
      this.state,
      this.shown,
      view,
      (id) => this.moveFor(id),
      (dexId, name) => this.gn.species(dexId, name),
    );
    // The buffered snapshot must arrive before the buffered events, so the
    // reset comes first and the newer buffered events replay after it.
    this.battleSubs.add(
      link.snapshots$.subscribe((m) => {
        player.reset(m.view as BattleView, m.seq);
        this.recorder.snapshot(m.view as BattleView, m.seq);
      }),
    );
    this.battleSubs.add(link.events$.subscribe((e) => {
      player.push(e);
      this.recorder.record(e);
    }));
    this.battleSubs.add(link.requests$.subscribe((r) => void this.answer(link, player, view, r)));
    this.battleSubs.add(link.lost$.subscribe(() => this.hostLost()));
    await player.ended;
  }

  /** Guest: once the screen has caught up with the question, ask the menu and send the answer. */
  private async answer(link: BattleLink, player: EventPlayer, view: Perspective, request: WireRequest): Promise<void> {
    if (this.forfeitPending) {
      link.answer(request.requestId, { kind: 'forfeit' });
      return;
    }
    if (this.lastRequest?.id === request.requestId) {
      if (this.lastRequest.answer) link.answer(request.requestId, this.lastRequest.answer);
      return;
    }
    const asked = { id: request.requestId, answer: null as WireAnswer | null };
    this.lastRequest = asked;
    await player.played(request.afterSeq);
    if (this.state.phase() !== 'fight') return;
    this.openRequest = request.requestId;
    const answer = await answerRequest(request, this.local, view, (id) => this.moveFor(id));
    if (this.openRequest !== request.requestId) return; // given up meanwhile
    this.openRequest = null;
    asked.answer = answer;
    link.answer(request.requestId, answer);
  }

  /** A move by id, named in this device's language. */
  private moveFor(id: string): Move | undefined {
    if (!this.moves.has(id)) {
      const move = MOVE_LIBRARY.find((m) => m.showdownId === id);
      this.moves.set(id, move && { ...move, name: this.gn.move(id, move.name) });
    }
    return this.moves.get(id);
  }

  /** The battle is decided: drop open questions and close the menu. */
  private finish(): void {
    const s = this.state;
    // The last patch (the result) is no presenter call: flush it out, so the
    // recording ends on the event that carries the outcome.
    this.broadcast?.flush();
    this.recordingBroadcast?.flush();
    // Coop run host: the run moves on (or ends) with this fight's outcome.
    if (this.link?.host && this.link.config.run && s.phase() === 'result') {
      const won = s.outcome() === 'win';
      this.session.recordRunOutcome(this.link.config.run.index, won, won ? this.setup.snapshotRunCarry() : null);
    }
    // Tournament PvP match host: the bracket records the winner (the engine's player side is match slot a).
    const pvp = this.link?.host ? this.link.config.tournament : undefined;
    if (pvp && s.phase() === 'result') {
      const seats = this.link!.config.seats;
      const winnerSide = s.outcome() === 'win' ? 'player' : 'opponent';
      const winnerSeat = seats.find((x) => x.side === winnerSide)?.seat ?? 0;
      this.session.recordTournamentPvp(pvp.round, pvp.index, winnerSeat);
    }
    this.local.cancel();
    s.isAnimating.set(false);
    s.menuState.set('main');
    s.replacingPos.set(null);
    s.setPrompt(null);
  }
}

