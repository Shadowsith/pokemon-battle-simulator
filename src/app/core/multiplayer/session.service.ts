import { Injectable, OnDestroy, computed, inject, isDevMode, signal } from '@angular/core';
import { Capacitor } from '@capacitor/core';
import { Subject, Subscription, first, firstValueFrom, timeout } from 'rxjs';
import { BattleFormat } from '../battle/battle-format';
import { background, randomOutdoorScene, timeOfDay } from '../battle/battle-background';
import {
  CoopRunChoice,
  EngineConfig,
  MULTI_TEAM_SIZE,
  MultiplayerMode,
  NpcTrainer,
  TEAM_BATTLE_SEATS,
  WireAnswer,
  isTeamMode,
} from '../battle/engine/events';
import { TournamentBracket } from '../battle/tournament-bracket';
import type { TeamPokemon } from '../models/team.model';
import {
  Tournament,
  TournamentConfig,
  TournamentEntrant,
  clampTournamentConfig,
  seatEntrantId,
} from '../models/tournament.model';
import { TournamentService, sanitizeTournament } from '../services/tournament.service';
import type { RunCarry } from '../services/trainer-run.service';
import { trainerLabel } from '../models/trainer.model';
import { DexDataService } from '../services/dex-data.service';
import { LanguageService } from '../services/language.service';
import { NpcTeamService } from '../services/npc-team.service';
import { TrainerRosterService } from '../services/trainer-roster.service';
import { SettingsService } from '../services/settings.service';
import { TeamService } from '../services/team.service';
import { BattleLink } from './battle-link';
import { BackgroundBattle } from './background-battle';
import { environment } from '../../../environments/environment';
import { OnlineRoomHandoff, OnlineSessionService } from './online-session.service';
import { BroadcastChannelTransport } from './broadcast-channel-transport';
import {
  LanPermission,
  LanTransport,
  WEB_SERVER_PORT
} from './lan-transport';
import { WebServerAddress, WebServerInfo } from './local-multiplayer.plugin';
import { isValidNickname, loadNickname, playerDisplayName, saveNickname, WebHostContext } from './web-host';
import { WebSocketTransport } from './websocket-transport';
import { CoopRun, StartExtras } from './coop-run';
import { ItemPreset, presetBag } from '../models/item-rules.model';
import { LobbyMessage } from './protocol';
import { HostSession, MultiplayerSession, SeatTournamentMessage, WEB_GRACE_MS } from './session';
import { ClientSession } from './client-session';
import { SpectatorSession } from './spectator-session';
import { MinigameLink } from './minigame-link';
import { MinigameDifficulty, MinigameStartConfig } from '../minigames/minigame-types';
import { MINIGAMES } from '../minigames/minigame-registry';
import { TournamentRun, matchKey } from './tournament-run';
import { MultiplayerTransport, PeerId, SessionInfo, onlineServerConfigured } from './transport';
import { DamageCalcService } from '../services/damage-calc.service';
import { StatusService } from '../services/status.service';
import { StatChangeService } from '../services/stat-change.service';
import { Side } from '../battle/battle-format';
import { seatFromEntrantId } from '../models/tournament.model';

/**
 * Angular facade over the plain session core (core/multiplayer/session.ts):
 * one active session per device, signals for the multiplayer page. The
 * transport is LAN-scoped: BroadcastChannel between browser tabs in dev
 * builds; the native LAN plugin (Capacitor) plugs in here in phase 3.
 */

export type MultiplayerPhase = 'idle' | 'lobby' | 'tournament' | 'battle' | 'minigame';

/** This device's place in a multiplayer tournament, as the hub shows it. */
export type TournamentSeatState =
  | { kind: 'fight'; round: number; index: number; opponent: TournamentEntrant; pvp: boolean }
  | { kind: 'waiting' }
  | { kind: 'out'; by: TournamentEntrant | null }
  | { kind: 'champion' };

/** Return route of the battle screen after a tournament match. */
const MULTIPLAYER_ROUTE = '/multiplayer';

/**
 * Web guest: the session of the auto-rejoin after a reload (concept 6.3) lives
 * in the {@link SpectatorSession} (sessionStorage, so a fresh tab starts
 * clean); the `clientId` (also sessionStorage) gives the guest its seat back.
 */

/** Matches package.json; both sides must run the same build to be accepted. */
const APP_VERSION = '0.0.0';

/** Known protocol/validation messages (German source strings) → translation keys with params. */
const ERROR_KEYS: [RegExp, string, (m: RegExpExecArray) => Record<string, unknown>][] = [
  [/^Bitte alle Apps aktualisieren\.$/, 'multiplayer.error.versionMismatch', () => ({})],
  [/^Session ist voll\.$/, 'multiplayer.error.sessionFull', () => ({})],
  [/^Die Session hat bereits begonnen\.$/, 'multiplayer.error.sessionStarted', () => ({})],
  [
    /^(.+) hat noch kein gültiges Team\.$/,
    'multiplayer.error.noValidTeam',
    (m) => ({ name: m[1] }),
  ],
  [/^(.+) ist noch nicht bereit\.$/, 'multiplayer.error.notReady', (m) => ({ name: m[1] })],
  [/^Doppelkampf braucht 2 Pokémon pro Team\.$/, 'multiplayer.tournament.needTwo', () => ({})],
  [/^Kein Ziel-Session angegeben\.$/, 'multiplayer.error.noTarget', () => ({})],
  [/^Session nicht gefunden/, 'multiplayer.error.sessionNotFound', () => ({})],
  [/^Keine Zuschauerplätze mehr frei\.$/, 'multiplayer.spectator.error.full', () => ({})],
  [/^Zuschauen ist in diesem Modus nicht möglich\.$/, 'multiplayer.spectator.error.mode', () => ({})],
  [/^Kein Team empfangen\.$/, 'multiplayer.validation.noTeam', () => ({})],
  [/^Bitte einen gültigen Nickname eingeben\.$/, 'multiplayer.webServer.nicknameInvalid', () => ({})],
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
  private readonly tournaments = inject(TournamentService);
  private readonly calc = inject(DamageCalcService);
  private readonly statusSvc = inject(StatusService);
  private readonly statSvc = inject(StatChangeService);

  readonly phase = signal<MultiplayerPhase>('idle');
  readonly discovered = signal<SessionInfo[]>([]);
  readonly lobby = signal<LobbyMessage | null>(null);
  readonly seat = signal(-1);
  readonly isHost = signal(false);
  /** An online room: seat 0 is the server's own and plays no part. */
  readonly onlineRoom = signal(false);
  readonly myReady = signal(false);
  readonly error = signal<string | null>(null);
  readonly startConfig = signal<EngineConfig | null>(null);
  /** Minigame mode: the round the play page takes (both roles). */
  readonly minigameStart = signal<MinigameStartConfig | null>(null);
  private readonly minigameTaken = signal(false);
  private readonly minigameRestartSub = new Subject<MinigameStartConfig>();
  /** A minigame rematch while the play page is already open: it restarts in place. */
  readonly minigameRestart$ = this.minigameRestartSub.asObservable();
  /** Header dot: false once a peer crossed the grace period. */
  readonly connected = signal(true);
  /** Local network access (iOS reports it; `denied` shows the settings banner in the lobby). */
  readonly lanPermission = signal<LanPermission>('unknown');
  /** This device confirmed a rematch on the result screen. */
  readonly rematchRequested = signal(false);
  private readonly rematchSub = new Subject<EngineConfig>();
  /** A second start after the battle page already took the first one (rematch). */
  readonly rematch$ = this.rematchSub.asObservable();
  private readonly lobbyReturnSub = new Subject<void>();
  /** The battle is over and the lobby is open again: the battle page heads back to it. */
  readonly lobbyReturn$ = this.lobbyReturnSub.asObservable();
  /** Multiplayer tournament: the shared state (host: its own run; guest: the host's last broadcast). */
  readonly tournament = signal<Tournament | null>(null);
  /** PvP matches of the tournament currently running ("round:index"). */
  readonly running = signal<string[]>([]);
  /** This device asked to start its PvP match and waits for the opponent. */
  readonly pvpRequested = signal(false);
  /** This device's seat (the host is seat 0). */
  readonly mySeat = computed(() => (this.isHost() ? 0 : this.seat()));
  /** The spectator additions: the spectating flag and the web rejoin role. */
  private readonly spectatorSession = new SpectatorSession();
  /** This device joined the running session as a spectator (read-only lobby and battle). */
  readonly spectating = this.spectatorSession.spectating;
  readonly tournamentBracket = computed(() => {
    const t = this.tournament();
    return t ? TournamentBracket.from(t.rounds, new Set(t.entrants.map((e) => e.id))) : null;
  });
  /** What this device can do in the tournament now. */
  readonly tournamentSeat = computed<TournamentSeatState | null>(() => {
    const t = this.tournament();
    const bracket = this.tournamentBracket();
    if (!t || !bracket) return null;
    const me = seatEntrantId(this.mySeat());
    const entrant = (id: string | null) => t.entrants.find((e) => e.id === id) ?? null;
    if (bracket.champion() === me) return { kind: 'champion' };
    const by = bracket.knockedOutBy(me);
    if (by) return { kind: 'out', by: entrant(by) };
    const ref = bracket.openMatch(me);
    if (!ref) return { kind: 'waiting' };
    const opponent = entrant(ref.match.a === me ? ref.match.b : ref.match.a)!;
    return { kind: 'fight', round: ref.round, index: ref.index, opponent, pvp: opponent.isPlayer };
  });

  readonly canStart = computed(() => {
    const lobby = this.lobby();
    if (!lobby) return false;
    // Minigames need no team: every seat just has to be ready.
    if (lobby.mode === 'minigame') {
      return this.isHost() && lobby.seats.length >= 2 && lobby.seats.every((s) => s.connected && s.ready);
    }
    return (
      this.isHost() &&
      lobby.seats.length >= (isTeamMode(lobby.mode) ? TEAM_BATTLE_SEATS : 2) &&
      lobby.seats.every((s) => s.connected && s.ready && s.teamPreview)
    );
  });

  private session: MultiplayerSession | null = null;
  /** Host, coop run: the run's progress (kept for this session only). */
  private coopRun: CoopRun | null = null;
  /** Lobby host's bag preset handed to every human seat when the battle starts. */
  readonly itemPreset = signal<ItemPreset>('none');
  /** Host, tournament: the settings chosen before hosting, and the run once started. */
  private tournamentConfig: TournamentConfig | null = null;
  private tournamentRun: TournamentRun | null = null;
  /** Host, tournament: the headless PvP battles between two guests, by match key. */
  private readonly background = new Map<string, BackgroundBattle>();
  /** The team this device brought into the lobby (a tournament's NPC matches use it). */
  private lockedTeam: TeamPokemon[] = [];
  /** The started battle, until the battle page takes it. */
  private link: BattleLink | null = null;
  private linkTaken = false;
  private transport: MultiplayerTransport | null = null;
  /** Set once an auto-rejoin was attempted, so a later startDiscovery does not retry it. */
  private autoRejoinTried = false;
  private subs = new Subscription();

  constructor() {
    // Online rooms (W3-B) hand their joined session over; adopt it into the LAN guest battle flow.
    inject(OnlineSessionService).registerHandoff((room) => this.adoptOnlineRoom(room));
  }

  private adoptOnlineRoom({ session, seat, team }: OnlineRoomHandoff): void {
    this.reset();
    this.bind(session);
    this.session = session;
    this.seat.set(seat);
    this.lockedTeam = (team as TeamPokemon[]) ?? [];
    this.onlineRoom.set(true);
    this.phase.set('lobby');
  }

  /** The feature exists in native apps, in dev builds (two tabs on ng serve), for web guests, and in web builds with an online server (W3-B). */
  static available(): boolean {
    return isDevMode() || Capacitor.isNativePlatform() || WebHostContext.active || onlineServerConfigured(environment.serverUrl);
  }

  /**
   * Local multiplayer (LAN / two tabs): native apps, dev builds and web guests
   * served by a LAN host. A plain web build has no local transport.
   */
  static localAvailable(): boolean {
    return isDevMode() || Capacitor.isNativePlatform() || WebHostContext.active;
  }

  /**
   * The online lobby (plan online-server.md, W3-B): needs a configured server.
   * Web builds and the native apps (Android, iOS, Electron) alike; it has its
   * own WebSocket session (`OnlineSessionService`), independent of the LAN
   * transport. The server must list each shell's origin in `ALLOWED_ORIGINS`
   * (deploy/docker-compose.yml).
   */
  static onlineAvailable(): boolean {
    return onlineServerConfigured(environment.serverUrl);
  }

  /** Native apps (Android, iOS, Electron) play over the LAN plugin. */
  static usesLan(): boolean {
    return Capacitor.isNativePlatform() || Capacitor.getPlatform() === 'electron';
  }

  /** "Webserver öffnen": Android (Java WebHost) and Electron; iOS has no host yet. */
  static webServerAvailable(): boolean {
    return Capacitor.getPlatform() === 'android' || Capacitor.getPlatform() === 'electron';
  }

  /** iOS: open the app's settings page to allow local network access again. */
  async openNetworkSettings(): Promise<void> {
    const transport = this.transport;
    if (transport instanceof LanTransport) await transport.openSettings();
  }

  // --- web server for browser guests (concept 4.5, 8) ------------------------

  /** Set once "Webserver öffnen" succeeded; null while closed. */
  readonly webServer = signal<WebServerInfo | null>(null);
  /** Interfaces the server is reachable on (re-read by "Adresse aktualisieren"). */
  readonly webAddresses = signal<WebServerAddress[]>([]);
  /** The QR code shows this address (hotspot first). */
  readonly selectedWebAddress = signal<WebServerAddress | null>(null);

  async openWebServer(): Promise<void> {
    const transport = this.ensureTransport();
    if (!(transport instanceof LanTransport)) {
      this.setError('Webserver ist auf dieser Plattform nicht verfügbar.');
      return;
    }
    try {
      const info = await transport.startWebServer(WEB_SERVER_PORT);
      this.webServer.set(info);
      this.applyWebAddresses(info.addresses);
    } catch (e) {
      this.setError(e instanceof Error ? e.message : String(e));
    }
  }

  async closeWebServer(): Promise<void> {
    const transport = this.transport;
    if (transport instanceof LanTransport) await transport.stopWebServer().catch(() => undefined);
    this.clearWebServer();
  }

  /**
   * Android keeps the web server open when a session is left (only closing
   * the app or sending it to the background stops it); Electron's plugin
   * still stops it together with the transport.
   */
  static webServerOutlivesSession(): boolean {
    return Capacitor.getPlatform() === 'android';
  }

  private clearWebServer(): void {
    this.webServer.set(null);
    this.webAddresses.set([]);
    this.selectedWebAddress.set(null);
  }

  /** Hotspot switched on after the server started: re-read the addresses. */
  async refreshWebAddresses(): Promise<void> {
    const transport = this.transport;
    if (!(transport instanceof LanTransport)) return;
    this.applyWebAddresses(await transport.refreshWebServerAddresses());
  }

  selectWebAddress(address: WebServerAddress): void {
    this.selectedWebAddress.set(address);
  }

  private applyWebAddresses(addresses: WebServerAddress[]): void {
    this.webAddresses.set(addresses);
    const previous = this.selectedWebAddress();
    this.selectedWebAddress.set(addresses.find((a) => a.ip === previous?.ip) ?? addresses[0] ?? null);
  }

  /** Multiplayer page: nickname of a web guest (validated, persisted, used as the lobby name). */
  setWebNickname(name: string): void {
    saveNickname(name);
  }

  webNicknameValid(name: string): boolean {
    return isValidNickname(name);
  }

  private playerName(): string {
    // Web guests may enter a nickname (concept 5.4); without one, and on native
    // devices, the player is labelled by their trainer sprite.
    const avatar = this.settings.trainerAvatar();
    return WebHostContext.active ? playerDisplayName(loadNickname(), avatar) : trainerLabel(avatar);
  }

  private ensureTransport(): MultiplayerTransport {
    if (!this.transport) {
      // Android: Java plugin; iOS: Swift plugin (ios/App/App/Multiplayer/); Electron:
      // plugins/local-multiplayer. Same API, all interoperable. A browser served by a
      // multiplayer host (web guest, concept 5.2) plays over its WebSocket. Dev web
      // builds: two tabs.
      if (SessionService.usesLan()) {
        const lan = new LanTransport();
        // Completes when the transport closes; the last known state stays (it is device-wide).
        lan.permission().subscribe((p) => this.lanPermission.set(p));
        // The plugin may stop the web server on its own (Android: app in the
        // background / device asleep); the card then offers to open it again.
        lan.webServerState().subscribe((ev) => {
          if (ev.state !== 'running') this.clearWebServer();
        });
        this.transport = lan;
      } else if (WebHostContext.active) {
        this.transport = new WebSocketTransport({ token: WebHostContext.token });
      } else {
        this.transport = new BroadcastChannelTransport();
      }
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
    this.maybeAutoRejoin();
  }

  /**
   * Web guest after a reload (concept 6.3): join the saved session again once
   * the host reports it. The WebSocket transport's `connect` only accepts the
   * currently reported session, so waiting for the poll is required.
   */
  private maybeAutoRejoin(): void {
    if (!WebHostContext.active || this.autoRejoinTried || this.session) return;
    const saved = this.spectatorSession.loadRejoin();
    if (!saved) return;
    this.autoRejoinTried = true;
    void firstValueFrom(
      this.ensureTransport()
        .discover()
        .pipe(
          first((list) => list.some((i) => i.sessionId === saved.info.sessionId)),
          timeout(10_000),
        ),
    )
      .then(() => this.join(saved.info, true, saved.role))
      .catch(() => this.spectatorSession.clearRejoin()); // the host has no such session (any more)
  }

  /**
   * Host a session: PvP 1 vs 1 (singles or doubles), PvP 2 vs 2 (four players,
   * doubles), coop against an NPC, or a
   * coop run through `run` (coop is always doubles), or a tournament with the
   * settings `tournament`; `turnSeconds` enables the optional turn timer.
   * Minigame mode: the game and the NPC difficulty instead of teams.
   */
  async host(
    mode: 'pvp-1v1' | 'pvp-2v2' | 'coop' | 'coop-run' | 'tournament' | 'minigame',
    format: BattleFormat,
    turnSeconds?: number,
    run?: CoopRunChoice,
    tournament?: TournamentConfig,
    minigame?: { game: string; difficulty: MinigameDifficulty },
  ): Promise<void> {
    this.reset();
    const coopRun = mode === 'coop-run' ? new CoopRun(run ?? { challenge: 'elite-four', regionId: 'kanto' }) : null;
    const tournamentConfig = mode === 'tournament' && tournament ? clampTournamentConfig(tournament) : null;
    if (mode === 'tournament' && !tournamentConfig) throw new Error('Turnier ohne Einstellungen.');
    const session = new HostSession({
      transport: this.ensureTransport(),
      role: 'host',
      name: this.playerName(),
      avatarId: this.settings.trainerAvatar(),
      appVersion: APP_VERSION,
      mode,
      format: mode === 'pvp-1v1' ? format : (tournamentConfig?.format ?? 'doubles'),
      run: coopRun?.choice,
      tournament: tournamentConfig ?? undefined,
      minigame: mode === 'minigame' ? minigame : undefined,
      // A tournament seats up to its bracket size, 2 vs 2 four players; the other modes keep their two seats.
      maxSeats: tournamentConfig ? tournamentConfig.size : isTeamMode(mode) ? TEAM_BATTLE_SEATS : 2,
      turnSeconds,
      legalMoves: (speciesId) => this.dex.legalMoves(speciesId),
    });
    this.bind(session);
    this.session = session;
    this.coopRun = coopRun;
    this.tournamentConfig = tournamentConfig;
    this.subs.add(session.tournament$.subscribe((m) => this.onSeatTournament(m)));
    // A coop run goes on with the next trainer once both confirmed "Weiter".
    if (coopRun) session.nextStart = () => coopRun.next();
    this.isHost.set(true);
    await session.open();
    this.phase.set('lobby');
    if (mode === 'minigame') session.setLocalReady(true); // no team; "Start" is the host's confirmation
    else this.pushLocalTeam();
  }

  /**
   * Join a discovered session as a client. `auto` rejoins after a page reload
   * (web guest, concept 6.3): a failure is silent, the join list shows again.
   * `role` 'spectator' joins without a seat ("Zuschauen").
   */
  async join(info: SessionInfo, auto = false, role: 'player' | 'spectator' = 'player'): Promise<void> {
    this.reset();
    this.spectatorSession.setRole(role);
    const transport = this.ensureTransport();
    const session = new ClientSession({
      transport,
      role: 'client',
      name: this.playerName(),
      avatarId: this.settings.trainerAvatar(),
      appVersion: APP_VERSION,
      target: info,
      // The host holds a web guest's seat for WEB_GRACE_MS; the guest waits just as long.
      graceMs: transport instanceof WebSocketTransport ? WEB_GRACE_MS : undefined,
    });
    this.bind(session);
    this.session = session;
    this.isHost.set(false);
    this.subs.add(session.tournament$.subscribe((raw) => this.onTournamentState(raw)));
    try {
      const welcome = await session.join(role);
      this.seat.set(welcome.seat);
      this.phase.set('lobby');
      if (!this.spectating()) this.pushLocalTeam(); // a spectator brings no team
      if (WebHostContext.active) this.spectatorSession.saveRejoin({ info, role });
    } catch (e) {
      await this.leave();
      this.startDiscovery(); // back in the join list
      if (auto) {
        this.spectatorSession.clearRejoin(); // the host's session is gone; the join list is the place to be
        return;
      }
      this.setError(e instanceof Error ? e.message : String(e)); // after leave(): reset() clears it
    }
  }

  /** Join a discovered session as a spectator ("Zuschauen"): no seat, a read-only lobby and battle. */
  async spectate(info: SessionInfo, auto = false): Promise<void> {
    await this.join(info, auto, 'spectator');
  }

  /** Send the active team into the lobby (host validates locally, client sends it). Minigames need no team. */
  private pushLocalTeam(): void {
    if (this.session instanceof HostSession && this.session.mode === 'minigame') return;
    const team = this.teams.activeTeam()?.pokemon ?? [];
    this.lockedTeam = team;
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
      if (session.mode === 'tournament') {
        await this.startTournament(session);
        return;
      }
      if (session.mode === 'minigame') {
        session.startMinigame();
        return;
      }
      let extras: StartExtras = {};
      if (this.coopRun) extras = this.coopRun.next() ?? {};
      else if (session.mode === 'coop') extras = { npc: await this.rollNpc(session.seatList.length * MULTI_TEAM_SIZE) };
      // The lobby host's item choice: every human seat gets the same bag.
      const bag = presetBag(this.itemPreset());
      if (bag) extras = { ...extras, items: { bag } };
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

  // --- tournament ----------------------------------------------------------

  /**
   * Host: roll the NPC field around every lobby seat (the humans spread over the
   * bracket) and send the tournament to the guests. No battle starts yet: each
   * player fights their NPC matches on their own device.
   */
  private async startTournament(session: HostSession): Promise<void> {
    const cfg = this.tournamentConfig!;
    for (const seat of session.seatList) {
      if (!seat.team) throw new Error(`${seat.name} hat noch kein gültiges Team.`);
      if (!seat.ready) throw new Error(`${seat.name} ist noch nicht bereit.`);
      if (cfg.format === 'doubles' && seat.team.length < 2) throw new Error('Doppelkampf braucht 2 Pokémon pro Team.');
    }
    const humans = session.seatList.map((s) => ({ id: seatEntrantId(s.seat), name: s.name, trainerId: s.avatarId }));
    const entrants = await this.tournaments.rollEntrants(cfg, humans);
    if (this.session !== session) return; // left while rolling
    const ids = entrants.map((e) => e.id);
    const bracket = TournamentBracket.create(ids, Math.random, humans.map((h) => h.id));
    this.lockedTeam = session.teamOf(0) ?? this.lockedTeam;
    this.tournamentRun = new TournamentRun({ config: cfg, entrants, rounds: bracket.toJSON(), status: 'active', lostTo: null });
    session.begin(); // the lobby is closed to new seats; no battle starts yet
    this.publishTournament();
  }

  /** Host: show and broadcast the run's current state. */
  private publishTournament(): void {
    const run = this.tournamentRun;
    if (!(this.session instanceof HostSession) || !run) return;
    const state = run.state;
    this.session.setTournament(state);
    this.showTournament(state.tournament, state.running);
  }

  private showTournament(state: Tournament, running: string[] = []): void {
    this.tournament.set(state);
    this.running.set(running);
    if (this.phase() === 'lobby') this.phase.set('tournament');
  }

  /** Guest: a state from the host; dropped unless it is a valid tournament for the lobby's seats. */
  private onTournamentState(raw: unknown): void {
    const lobbySeats = this.lobby()?.seats ?? [];
    const humanIds = lobbySeats.length
      ? lobbySeats.map((s) => seatEntrantId(s.seat))
      : [seatEntrantId(this.mySeat())];
    const s = (raw ?? {}) as Record<string, unknown>;
    const state = sanitizeTournament(s['tournament'], humanIds);
    if (!state) return;
    const running = Array.isArray(s['running']) ? s['running'].filter((k): k is string => typeof k === 'string') : [];
    this.showTournament(state, running);
  }

  /** Host: a guest reported an NPC match or asked to start a PvP match. */
  private onSeatTournament({ seat, msg }: SeatTournamentMessage): void {
    const run = this.tournamentRun;
    if (!run) return;
    if (msg.t === 'tournamentReport') {
      if (run.report(seat, msg.round, msg.index, msg.won)) this.publishTournament();
    } else {
      this.votePvp(seat, msg.round, msg.index);
    }
  }

  /** Host: once both seats of a human-vs-human match asked for it, start it (any round). */
  private votePvp(seat: number, round: number, index: number): void {
    const session = this.session;
    const cfg = this.tournamentConfig;
    const run = this.tournamentRun;
    if (!(session instanceof HostSession) || !cfg || !run?.votePvp(seat, round, index)) return;
    this.publishTournament();
    const ref = run.pvpMatch(seat);
    if (!ref) return;
    const scene = cfg.background === 'random' ? randomOutdoorScene() : cfg.background;
    const aSeat = seatFromEntrantId(ref.match.a!)!;
    const bSeat = seatFromEntrantId(ref.match.b!)!;
    const key = matchKey(round, index);
    const sides = new Map<number, Side>([
      [aSeat, 'player'],
      [bSeat, 'opponent'],
    ]);
    try {
      session.startBattle(
        key,
        [aSeat, bSeat],
        { tournament: { round, index }, background: background(scene, timeOfDay(new Date())) },
        sides,
      );
      // Host vs guest: the host's battle page plays it. Guest vs guest: headless here.
      if (aSeat !== 0 && bSeat !== 0) this.startBackgroundBattle(key, aSeat, bSeat);
    } catch (e) {
      this.setError(e instanceof Error ? e.message : String(e));
    }
  }

  /** Host: run a guest-vs-guest PvP match headless until its engine decides. */
  private startBackgroundBattle(key: string, aSeat: number, bSeat: number): void {
    const session = this.session;
    if (!(session instanceof HostSession)) return;
    const battle = session.battle(key);
    if (!battle) return;
    const bg = new BackgroundBattle(
      battle,
      aSeat,
      bSeat,
      { calc: this.calc, status: this.statusSvc, statChange: this.statSvc },
      (fromSeq, events) => session.sendEvents(fromSeq, events, key),
      (seat, request) => session.sendRequest(seat, request, key),
      (winner) => {
        this.background.delete(key);
        bg.dispose();
        if (this.tournamentRun?.recordPvp(Number(key.split(':')[0]), Number(key.split(':')[1]), winner)) {
          this.publishTournament();
        }
      },
    );
    this.background.set(key, bg);
    this.subs.add(
      session.battleReattach$(key).subscribe((peer) => {
        const seat = session.seatOfPeer(peer);
        if (seat !== null) bg.resendPending(seat);
      }),
    );
  }

  /** Host: route a guest's answer to the background battle it belongs to. */
  private onSeatCommand(seat: number, requestId: string, answer: WireAnswer, battle?: string): void {
    if (!battle) return;
    this.background.get(battle)?.answer(seat, requestId, answer);
  }

  /**
   * "Kampf starten" on the hub. An NPC match is handed to the battle screen as
   * a local fight (true: navigate there); a human opponent is asked for and the
   * PvP battle starts once both players did (false: stay on the hub).
   */
  fightTournament(): boolean {
    const state = this.tournamentSeat();
    const t = this.tournament();
    if (state?.kind !== 'fight' || !t) return false;
    const { round, index } = state;
    if (state.pvp) {
      this.pvpRequested.set(true);
      if (this.session instanceof HostSession) this.votePvp(0, round, index);
      else if (this.session instanceof ClientSession) this.session.sendTournamentFight(round, index);
      return false;
    }
    this.tournaments.setPending({
      opponent: state.opponent,
      config: t.config,
      team: this.lockedTeam,
      report: (won) => this.reportTournament(round, index, won),
      returnRoute: MULTIPLAYER_ROUTE,
    });
    return true;
  }

  /** The outcome of this device's NPC match (the host decides; a guest sends it). */
  private reportTournament(round: number, index: number, won: boolean): void {
    if (this.session instanceof HostSession) {
      if (this.tournamentRun?.report(0, round, index, won)) this.publishTournament();
    } else if (this.session instanceof ClientSession) {
      this.session.sendTournamentReport(round, index, won);
    }
  }

  /** Host: the outcome of a PvP match from the host's own battle engine (battle page) or a background battle. */
  recordTournamentPvp(round: number, index: number, winnerSeat: number): void {
    if (this.tournamentRun?.recordPvp(round, index, winnerSeat)) this.publishTournament();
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
        nature: m.nature,
      })),
    };
  }

  /** Lobby label of a session mode. */
  modeLabel(mode: MultiplayerMode): string {
    return this.lang.t(`multiplayer.mode.${mode}`);
  }

  /** The playable minigames for the lobby's mode select (labels translated). */
  minigames(): { id: string; label: string }[] {
    return MINIGAMES.map((g) => ({ id: g.id, label: this.lang.t(`${g.i18nKey}.name`) }));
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
    // Every battle page asks, a local one (a tournament's NPC match) too: only a started battle can be taken,
    // else the next start (the tournament final) would count as a rematch of a page that is gone.
    if (this.linkTaken || !this.link) return null;
    this.linkTaken = true;
    return this.link;
  }

  /** The current battle link, without the one-shot take (used for a rematch on the open battle page). */
  currentBattle(): BattleLink | null {
    return this.link;
  }

  // --- minigame mode ---------------------------------------------------------

  /** This seat picked its Pokémon in the lobby (host: local, guest: sent to the host). */
  setMgSpecies(species: number): void {
    if (this.session instanceof HostSession) this.session.setLocalMgPick(species);
    else if (this.session instanceof ClientSession) this.session.sendMgPick(species);
  }

  /** A minigame round the play page has not taken yet. */
  hasPendingMinigame(): boolean {
    return !!this.minigameStart() && !this.minigameTaken();
  }

  /**
   * The started minigame round for the play page; null when there is none or
   * the page already took it (a rematch re-arms it on the next `mgStart`).
   */
  takeMinigame(): MinigameLink | null {
    const start = this.minigameStart();
    if (!start || this.minigameTaken() || !this.session) return null;
    this.minigameTaken.set(true);
    return new MinigameLink(this.session, start, this.mySeat());
  }

  /** Confirm a rematch on the result screen; the host starts a fresh battle once every seat confirmed. */
  rematch(): void {
    this.rematchRequested.set(true);
    if (this.session instanceof HostSession) this.session.setLocalRematch(true);
    else if (this.session instanceof ClientSession) this.session.setRematch(true);
  }

  /**
   * "Zur Lobby" on the result screen: the host reopens the lobby, a guest asks
   * the host for it. Every device then returns together (see `onLobbyReturn`).
   */
  toLobby(): void {
    if (this.session instanceof HostSession) this.session.returnToLobby();
    else if (this.session instanceof ClientSession) this.session.requestLobby();
  }

  /** The lobby is open again: drop the finished battle and start the lobby round afresh (teams are sent again). */
  private onLobbyReturn(session: MultiplayerSession): void {
    this.link?.dispose();
    this.link = null;
    this.linkTaken = false;
    this.startConfig.set(null);
    this.rematchRequested.set(false);
    this.myReady.set(false);
    // A coop run starts over from its first trainer.
    if (this.coopRun && session instanceof HostSession) {
      const run = new CoopRun(this.coopRun.choice);
      this.coopRun = run;
      session.nextStart = () => run.next();
    }
    this.phase.set('lobby');
    if (!this.spectating()) this.pushLocalTeam(); // the active team may have changed since the lobby (a spectator brings none)
    this.lobbyReturnSub.next();
  }

  async leave(): Promise<void> {
    const session = this.session;
    const transport = this.transport;
    this.reset();
    this.spectatorSession.clearRejoin(); // deliberate leave: a reload should not rejoin
    // Closing a session closes its transport; the next host / join / discovery opens a fresh one.
    this.transport = null;
    if (transport instanceof LanTransport && !SessionService.webServerOutlivesSession()) this.clearWebServer();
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
    for (const bg of this.background.values()) bg.dispose();
    this.background.clear();
    this.session = null;
    this.coopRun = null;
    this.tournamentConfig = null;
    this.tournamentRun = null;
    this.lockedTeam = [];
    this.tournament.set(null);
    this.running.set([]);
    this.pvpRequested.set(false);
    this.phase.set('idle');
    this.lobby.set(null);
    this.seat.set(-1);
    this.isHost.set(false);
    this.onlineRoom.set(false);
    this.myReady.set(false);
    this.error.set(null);
    this.startConfig.set(null);
    this.minigameStart.set(null);
    this.minigameTaken.set(false);
    this.connected.set(true);
    this.rematchRequested.set(false);
    this.spectatorSession.reset();
  }

  private bind(session: MultiplayerSession): void {
    this.subs.add(session.lobby$.subscribe((l) => this.lobby.set(l)));
    this.subs.add(
      session.start$.subscribe((config) => {
        // A spectator watches every non-tournament start of this session instead of playing one.
        const spectator = this.spectating() && !config.tournament;
        // A tournament PvP match this device does not play runs headless on the host; its start is not a page battle.
        if (!spectator && !config.seats.some((s) => s.seat === this.mySeat())) return;
        this.link = new BattleLink(
          session,
          config,
          spectator ? -1 : session instanceof ClientSession ? session.seat : 0,
          undefined,
          spectator ? { spectator: true } : {},
        );
        this.startConfig.set(config);
        this.phase.set('battle');
        this.rematchRequested.set(false); // a new battle: "Revanche" / "Weiter" may be confirmed again
        this.pvpRequested.set(false);
        // A battle page already took the first start: this is a rematch, hand it to that page.
        if (this.linkTaken) this.rematchSub.next(config);
      }),
    );
    this.subs.add(session.lobbyReturn$.subscribe(() => this.onLobbyReturn(session)));
    this.subs.add(session.reject$.subscribe((r) => this.setError(r)));
    this.subs.add(session.teamRejected$.subscribe((r) => this.setError(r)));
    this.subs.add(
      session.mgStart$.subscribe((config) => {
        this.minigameStart.set(config);
        this.phase.set('minigame');
        this.rematchRequested.set(false);
        // A play page already took the first start: this is a rematch, hand it to that page.
        if (this.minigameTaken()) {
          this.minigameTaken.set(false);
          this.minigameRestartSub.next(config);
        }
      }),
    );
    if (session instanceof HostSession) {
      // Route a guest's answer to the background battle it belongs to.
      this.subs.add(
        session.seatCommands$.subscribe(({ seat, msg }) => this.onSeatCommand(seat, msg.requestId, msg.answer, msg.battle))
      );
    }
    this.subs.add(
      session.peerEvents$.subscribe((ev) => {
        this.connected.set(ev.state === 'connected');
        if (ev.state === 'lost') this.onPeerLost(ev.peer);
      }),
    );
  }

  /**
   * Host, tournament: a guest is gone for good. Its open match counts as a
   * loss; a PvP battle it plays ends with its forfeit (the engine records it).
   */
  private onPeerLost(peer: PeerId): void {
    const session = this.session;
    if (!(session instanceof HostSession) || !this.tournamentRun) return;
    const seat = session.seatOfPeer(peer);
    if (seat === null || seat === 0) return;
    const key = [...this.background.keys()].find((k) => {
      const bg = this.background.get(k)!;
      return bg.playerSeat === seat || bg.opponentSeat === seat;
    });
    if (key) this.background.get(key)?.forfeitSeat(seat);
    else if (this.tournamentRun.forfeit(seat)) this.publishTournament();
  }
}
