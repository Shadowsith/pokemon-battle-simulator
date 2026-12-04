import { Injectable, OnDestroy, computed, inject, isDevMode, signal } from '@angular/core';
import { Capacitor } from '@capacitor/core';
import { Subject, Subscription } from 'rxjs';
import { BattleFormat } from '../battle/battle-format';
import { CoopRunChoice, EngineConfig, MULTI_TEAM_SIZE, MultiplayerMode, NpcTrainer } from '../battle/engine/events';
import type { RunCarry } from '../services/trainer-run.service';
import { trainerLabel } from '../models/trainer.model';
import { DexDataService } from '../services/dex-data.service';
import { LanguageService } from '../services/language.service';
import { NpcTeamService } from '../services/npc-team.service';
import { TrainerRosterService } from '../services/trainer-roster.service';
import { SettingsService } from '../services/settings.service';
import { TeamService } from '../services/team.service';
import { BattleLink } from './battle-link';
import { BroadcastChannelTransport } from './broadcast-channel-transport';
import { LanTransport } from './lan-transport';
import { CoopRun, StartExtras } from './coop-run';
import { LobbyMessage } from './protocol';
import { ClientSession, HostSession, MultiplayerSession } from './session';
import { MultiplayerTransport, SessionInfo } from './transport';

/**
 * Angular facade over the plain session core (core/multiplayer/session.ts):
 * one active session per device, signals for the multiplayer page. The
 * transport is LAN-scoped: BroadcastChannel between browser tabs in dev
 * builds; the native LAN plugin (Capacitor) plugs in here in phase 3.
 */

export type MultiplayerPhase = 'idle' | 'lobby' | 'battle';

/** Matches package.json; both sides must run the same build to be accepted. */
const APP_VERSION = '0.0.0';

/** Known protocol/validation messages (German source strings) → translation keys with params. */
const ERROR_KEYS: [RegExp, string, (m: RegExpExecArray) => Record<string, unknown>][] = [
  [
    /^LAN-Transport auf nativen Geräten folgt in Phase 3/,
    'multiplayer.error.lanPhase3',
    () => ({}),
  ],
  [/^Bitte beide Apps aktualisieren\.$/, 'multiplayer.error.versionMismatch', () => ({})],
  [/^Session ist voll\.$/, 'multiplayer.error.sessionFull', () => ({})],
  [/^Die Session hat bereits begonnen\.$/, 'multiplayer.error.sessionStarted', () => ({})],
  [
    /^(.+) hat noch kein gültiges Team\.$/,
    'multiplayer.error.noValidTeam',
    (m) => ({ name: m[1] }),
  ],
  [/^(.+) ist noch nicht bereit\.$/, 'multiplayer.error.notReady', (m) => ({ name: m[1] })],
  [/^Kein Ziel-Session angegeben\.$/, 'multiplayer.error.noTarget', () => ({})],
  [/^Session nicht gefunden/, 'multiplayer.error.sessionNotFound', () => ({})],
  [/^Kein Team empfangen\.$/, 'multiplayer.validation.noTeam', () => ({})],
  [/^Das Team braucht mindestens 1 Pokémon\.$/, 'multiplayer.validation.minOne', () => ({})],
  [/^Maximal (\d+) Pokémon pro Team\.$/, 'multiplayer.validation.maxTeam', (m) => ({ max: m[1] })],
  [/^Ein Pokémon im Team ist ungültig\.$/, 'multiplayer.validation.invalidMon', () => ({})],
  [
    /^(.+) ist kein bekanntes Pokémon\.$/,
    'multiplayer.validation.unknownSpecies',
    (m) => ({ id: m[1] }),
  ],
  [/^Unbekanntes Item bei (.+)\.$/, 'multiplayer.validation.unknownItem', (m) => ({ name: m[1] })],
  [/^(.+) hat keine Attacken\.$/, 'multiplayer.validation.noMoves', (m) => ({ name: m[1] })],
  [/^Unbekannte Attacke: (.+)\.$/, 'multiplayer.validation.unknownMove', (m) => ({ move: m[1] })],
  [
    /^(.+) ist nicht im Lernset von (.+)\.$/,
    'multiplayer.validation.notLearnable',
    (m) => ({ move: m[1], name: m[2] }),
  ],
];

@Injectable({ providedIn: 'root' })
export class SessionService implements OnDestroy {
  private readonly settings = inject(SettingsService);
  private readonly teams = inject(TeamService);
  private readonly dex = inject(DexDataService);
  private readonly lang = inject(LanguageService);
  private readonly npcTeam = inject(NpcTeamService);
  private readonly roster = inject(TrainerRosterService);

  readonly phase = signal<MultiplayerPhase>('idle');
  readonly discovered = signal<SessionInfo[]>([]);
  readonly lobby = signal<LobbyMessage | null>(null);
  readonly seat = signal(-1);
  readonly isHost = signal(false);
  readonly myReady = signal(false);
  readonly error = signal<string | null>(null);
  readonly startConfig = signal<EngineConfig | null>(null);
  /** Header dot: false once a peer crossed the grace period. */
  readonly connected = signal(true);
  /** This device confirmed a rematch on the result screen. */
  readonly rematchRequested = signal(false);
  private readonly rematchSub = new Subject<EngineConfig>();
  /** A second start after the battle page already took the first one (rematch). */
  readonly rematch$ = this.rematchSub.asObservable();

  readonly canStart = computed(() => {
    const lobby = this.lobby();
    return (
      this.isHost() &&
      !!lobby &&
      lobby.seats.length >= 2 &&
      lobby.seats.every((s) => s.connected && s.ready && s.teamPreview)
    );
  });

  private session: MultiplayerSession | null = null;
  /** Host, coop run: the run's progress (kept for this session only). */
  private coopRun: CoopRun | null = null;
  /** The started battle, until the battle page takes it. */
  private link: BattleLink | null = null;
  private linkTaken = false;
  private transport: MultiplayerTransport | null = null;
  private subs = new Subscription();

  /** The feature exists in native apps and in dev builds (two tabs on ng serve). */
  static available(): boolean {
    return isDevMode() || Capacitor.isNativePlatform();
  }

  private playerName(): string {
    return trainerLabel(this.settings.trainerAvatar());
  }

  private ensureTransport(): MultiplayerTransport {
    if (!this.transport) {
      const platform = Capacitor.getPlatform();
      // Android: java plugin; Electron: plugins/local-multiplayer (same API, interoperable).
      if (platform === 'android' || platform === 'electron') this.transport = new LanTransport();
      else if (Capacitor.isNativePlatform()) throw new Error(`LAN-Transport für ${platform} folgt in Phase 3.`);
      else this.transport = new BroadcastChannelTransport();
    }
    return this.transport;
  }

  /** Idle phase: list the sessions discoverable on the local network. */
  startDiscovery(): void {
    this.subs.add(
      this.ensureTransport()
        .discover()
        .subscribe((list) => this.discovered.set(list)),
    );
  }

  /**
   * Host a session: PvP 1 vs 1 (singles or doubles), coop against an NPC, or a
   * coop run through `run` (coop is always doubles); `turnSeconds` enables the
   * optional turn timer.
   */
  async host(
    mode: 'pvp-1v1' | 'coop' | 'coop-run',
    format: BattleFormat,
    turnSeconds?: number,
    run?: CoopRunChoice,
  ): Promise<void> {
    this.reset();
    const coopRun = mode === 'coop-run' ? new CoopRun(run ?? { challenge: 'elite-four', regionId: 'kanto' }) : null;
    const session = new HostSession({
      transport: this.ensureTransport(),
      role: 'host',
      name: this.playerName(),
      avatarId: this.settings.trainerAvatar(),
      appVersion: APP_VERSION,
      mode,
      format: mode === 'pvp-1v1' ? format : 'doubles',
      run: coopRun?.choice,
      maxSeats: 2,
      turnSeconds,
      legalMoves: (speciesId) => this.dex.legalMoves(speciesId),
    });
    this.bind(session);
    this.session = session;
    this.coopRun = coopRun;
    // A coop run goes on with the next trainer once both confirmed "Weiter".
    if (coopRun) session.nextStart = () => coopRun.next();
    this.isHost.set(true);
    await session.open();
    this.phase.set('lobby');
    this.pushLocalTeam();
  }

  /** Join a discovered session as a client. */
  async join(info: SessionInfo): Promise<void> {
    this.reset();
    const session = new ClientSession({
      transport: this.ensureTransport(),
      role: 'client',
      name: this.playerName(),
      avatarId: this.settings.trainerAvatar(),
      appVersion: APP_VERSION,
      target: info,
    });
    this.bind(session);
    this.session = session;
    this.isHost.set(false);
    try {
      const welcome = await session.join();
      this.seat.set(welcome.seat);
      this.phase.set('lobby');
      this.pushLocalTeam();
    } catch (e) {
      await this.leave();
      this.startDiscovery(); // back in the join list
      this.setError(e instanceof Error ? e.message : String(e)); // after leave(): reset() clears it
    }
  }

  /** Send the active team into the lobby (host validates locally, client sends it). */
  private pushLocalTeam(): void {
    const team = this.teams.activeTeam()?.pokemon ?? [];
    if (this.session instanceof HostSession) {
      void this.session.setLocalTeam(team).then((err) => (err ? this.setError(err) : null));
    } else if (this.session instanceof ClientSession) {
      this.session.setTeam(team);
    }
  }

  setReady(on: boolean): void {
    this.myReady.set(on);
    if (this.session instanceof HostSession) this.session.setLocalReady(on);
    else if (this.session instanceof ClientSession) this.session.setReady(on);
  }

  /** Host only: start the battle once every seat is ready (coop: after rolling the NPC; a coop run: its first trainer). */
  async start(): Promise<void> {
    const session = this.session;
    if (!(session instanceof HostSession)) return;
    try {
      let extras: StartExtras = {};
      if (this.coopRun) extras = this.coopRun.next() ?? {};
      else if (session.mode === 'coop') extras = { npc: await this.rollNpc(session.seatList.length * MULTI_TEAM_SIZE) };
      if (this.session !== session) return; // left while rolling
      session.start(extras);
    } catch (e) {
      this.setError(e instanceof Error ? e.message : String(e));
    }
  }

  /** Host, coop run: the outcome of fight `index` (status and PP of the shared party carry over after a win). */
  recordRunOutcome(index: number, won: boolean, carry: RunCarry | null): void {
    this.coopRun?.record(index, won, carry);
  }

  /** Coop: a random NPC trainer with a party of `size` (the players' Pokémon together). */
  private async rollNpc(size: number): Promise<NpcTrainer> {
    const [avatarId, team] = await Promise.all([this.roster.randomId(), this.npcTeam.generate(size)]);
    return {
      avatarId,
      team: team.map((m) => ({
        speciesNum: m.dexId,
        name: m.name,
        types: m.types,
        moves: m.moves.map((mv) => mv.showdownId),
        item: m.item,
      })),
    };
  }

  /** Lobby label of a session mode. */
  modeLabel(mode: MultiplayerMode): string {
    return this.lang.t(`multiplayer.mode.${mode}`);
  }

  /**
   * The started battle for the battle page; null when there is none or the
   * page already took it (a reload of the battle page plays a normal battle).
   */
  /** A started battle the battle page has not taken yet. */
  hasPendingBattle(): boolean {
    return !!this.link && !this.linkTaken;
  }

  takeBattle(): BattleLink | null {
    if (this.linkTaken) return null;
    this.linkTaken = true;
    return this.link;
  }

  /** The current battle link, without the one-shot take (used for a rematch on the open battle page). */
  currentBattle(): BattleLink | null {
    return this.link;
  }

  /** Confirm a rematch on the result screen; the host starts a fresh battle once every seat confirmed. */
  rematch(): void {
    this.rematchRequested.set(true);
    if (this.session instanceof HostSession) this.session.setLocalRematch(true);
    else if (this.session instanceof ClientSession) this.session.setRematch(true);
  }

  async leave(): Promise<void> {
    const session = this.session;
    const transport = this.transport;
    this.reset();
    // Closing a session closes its transport; the next host / join / discovery opens a fresh one.
    this.transport = null;
    if (session) await session.close();
    else await transport?.close();
  }

  ngOnDestroy(): void {
    void this.leave();
  }

  /** Surface an error message, translating known protocol/validation texts. */
  setError(message: string): void {
    for (const [pattern, key, params] of ERROR_KEYS) {
      const m = pattern.exec(message);
      if (m) {
        this.error.set(this.lang.t(key, params(m)));
        return;
      }
    }
    this.error.set(message);
  }

  private reset(): void {
    this.link?.dispose();
    this.link = null;
    this.linkTaken = false;
    this.subs.unsubscribe();
    this.subs = new Subscription();
    this.session = null;
    this.coopRun = null;
    this.phase.set('idle');
    this.lobby.set(null);
    this.seat.set(-1);
    this.isHost.set(false);
    this.myReady.set(false);
    this.error.set(null);
    this.startConfig.set(null);
    this.connected.set(true);
    this.rematchRequested.set(false);
  }

  private bind(session: MultiplayerSession): void {
    this.subs.add(session.lobby$.subscribe((l) => this.lobby.set(l)));
    this.subs.add(
      session.start$.subscribe((config) => {
        this.link = new BattleLink(session, config, session instanceof ClientSession ? session.seat : 0);
        this.startConfig.set(config);
        this.phase.set('battle');
        this.rematchRequested.set(false); // a new battle: "Revanche" / "Weiter" may be confirmed again
        // A battle page already took the first start: this is a rematch, hand it to that page.
        if (this.linkTaken) this.rematchSub.next(config);
      }),
    );
    this.subs.add(session.reject$.subscribe((r) => this.setError(r)));
    this.subs.add(session.teamRejected$.subscribe((r) => this.setError(r)));
    this.subs.add(
      session.peerEvents$.subscribe((ev) => {
        this.connected.set(ev.state === 'connected');
      }),
    );
  }
}
