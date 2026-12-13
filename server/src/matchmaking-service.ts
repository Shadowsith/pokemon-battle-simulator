/**
 * Random battle matchmaking ("Zufallskampf",
 * docs/multiplayer-server-concept.md, section F; plan task W2-C): one FIFO
 * queue per mode / format. A queue entry must have pinged within the
 * liveness window to be matched; a dropped connection keeps its place for
 * the grace period (reconnecting with the same clientId restores the
 * waiting time); a drop during the `matchFound` countdown cancels the match
 * and requeues the partner at the front; nobody is matched with themselves
 * and two players are not immediately rematched while anyone else waits.
 * After the prompt delay the player gets a `queueStatus` prompt, after the
 * timeout delay the entry is removed with `queueStatus { state: 'timeout' }`.
 *
 * Matches become private rooms through the shared `RoomFactory` (W2-B);
 * coop pairs just pass mode `coop` — the room rolls the NPC.
 */

import type { BattleFormat } from '../../src/app/core/battle/battle-format';
import { PROTOCOL_VERSION } from '../../src/app/core/multiplayer/protocol';
import type {
  MatchFoundMessage,
  OnlineMode,
  QueueErrorMessage,
  QueueStatusMessage,
} from '../../src/app/core/multiplayer/protocol-online';
import type { TeamValidation } from '../../src/app/core/multiplayer/team-validation';
import type { Connection, PrivateMatchOptions, RoomFactory, RoomHandle } from './contracts';
import { ServerLogger } from './logger';
import type { PlayerSearch } from './lobby-service';
import { Scheduler, SystemScheduler } from './lobby/clock';

/** Queue bookkeeping the lobby needs from the matchmaking service. */
export interface QueueLobby {
  setPlayerStatus(conn: Connection, status: 'searching' | 'lobby' | 'room', search?: PlayerSearch): void;
  setQueueCount(mode: OnlineMode, format: BattleFormat, count: number): void;
  /** Display record for `matchFound` (unique names live in the lobby). */
  playerOf(conn: Connection): { id: string; name: string; avatarId: string } | undefined;
}

/** Team validation at `queueJoin` (the shared strict validator, injected). */
export type TeamValidator = (team: unknown) => Promise<TeamValidation>;

export interface MatchmakingOptions {
  /** A queued connection must have pinged within this window to match. */
  livenessMs: number;
  /** How long a dropped entry keeps its place (same clientId restores it). */
  graceMs: number;
  /** `matchFound` countdown before the battle starts. */
  countdownMs: number;
  /** Waiting time after which the player gets the "keep searching?" prompt. */
  promptMs: number;
  /** Waiting time after which the entry is removed with a timeout. */
  timeoutMs: number;
  /** Interval of the periodic `queueStatus { state: 'searching' }` update. */
  statusIntervalMs: number;
  /** Matching / expiry tick. */
  tickMs: number;
  /** Modes this deployment matches (M1: PvP 1 vs 1 and coop vs NPC). */
  supportedModes: readonly OnlineMode[];
}

export const DEFAULT_MATCHMAKING_OPTIONS: MatchmakingOptions = {
  livenessMs: 10_000,
  graceMs: 30_000,
  countdownMs: 5_000,
  promptMs: 180_000,
  timeoutMs: 600_000,
  statusIntervalMs: 10_000,
  tickMs: 1_000,
  supportedModes: ['pvp-1v1', 'coop'],
};

/** One queue entry; `conn` is unset while a dropped entry waits for grace. */
interface QueueEntry {
  conn: Connection;
  clientId: string | undefined;
  mode: OnlineMode;
  format: BattleFormat;
  /** The team validated at `queueJoin`; handed to the room with the match. */
  team: unknown;
  /** Waiting time anchor (never changes across a grace rejoin / requeue). */
  joinedAt: number;
  lastAliveAt: number;
  lastStatusAt: number;
  prompted: boolean;
  /** Clock value of the connection drop; set while the grace period runs. */
  droppedAt?: number;
}

/** A match between two entries during the `matchFound` countdown. */
interface PendingMatch {
  room: RoomHandle;
  countdown: () => void;
  entries: [QueueEntry, QueueEntry];
}

/** Queue key of a mode / format combination (`queueCounts` uses the same). */
export function queueKey(mode: OnlineMode, format: BattleFormat): string {
  return `${mode}/${format}`;
}

/**
 * Player identity for self-match and rematch checks: the connection id, never
 * the client-supplied `clientId` (REVIEW-OS-A-security #2 — `clientId` is
 * public, so a second connection presenting a victim's `clientId` must not
 * block the victim's `queueJoin` or take their live queue slot).
 */
function identityOf(conn: Connection): string {
  return conn.id;
}

export class MatchmakingService {
  private static readonly log = ServerLogger.for('MatchmakingService');

  private readonly options: MatchmakingOptions;
  private readonly scheduler: Scheduler;
  private readonly rooms: RoomFactory;
  private readonly lobby: QueueLobby;
  private readonly validateTeam: TeamValidator;
  private readonly queues = new Map<string, QueueEntry[]>();
  /** Last matched opponent per player identity (no immediate rematches). */
  private readonly lastOpponent = new Map<string, string>();
  /** Matches in their `matchFound` countdown; a drop cancels them. */
  private readonly pending = new Set<PendingMatch>();
  private readonly cancelTick: () => void;

  constructor(
    deps: { rooms: RoomFactory; lobby: QueueLobby; validateTeam: TeamValidator; scheduler?: Scheduler },
    options: Partial<MatchmakingOptions> = {},
  ) {
    this.rooms = deps.rooms;
    this.lobby = deps.lobby;
    this.validateTeam = deps.validateTeam;
    this.options = { ...DEFAULT_MATCHMAKING_OPTIONS, ...options };
    this.scheduler = deps.scheduler ?? new SystemScheduler();
    // Scheduler callbacks run guarded (REVIEW-OS-W2-security n2): a throw is
    // logged, never an uncaught exception that kills the process.
    this.cancelTick = this.scheduler.every(this.options.tickMs, () => this.guarded('tick', () => this.tick()));
  }

  /** Runs a scheduler callback; a throw is logged, never rethrown. */
  private guarded(method: string, fn: () => void): void {
    try {
      fn();
    } catch (err) {
      MatchmakingService.log.error(method, 'scheduler callback failed', { err });
    }
  }

  dispose(): void {
    this.cancelTick();
    for (const match of this.pending) match.countdown();
    this.pending.clear();
    this.queues.clear();
  }

  // --- protocol entry points (router, W2-A) ------------------------------------

  /** `queueJoin { mode, format, team }`; answers on the connection. */
  async join(conn: Connection, req: { mode: OnlineMode; format: BattleFormat; team: unknown }): Promise<void> {
    if (!this.options.supportedModes.includes(req.mode)) {
      this.queueError(conn, 'unsupportedMode');
      return;
    }
    if (this.findEntry(conn) !== undefined || this.inPendingMatch(conn)) {
      this.queueError(conn, 'busy');
      return;
    }
    // Grace rejoin only: a *dropped* entry keeps its place for the same
    // clientId (REVIEW-OS-A-security #2 keeps clientId for exactly this soft
    // reattach). A live entry belongs to its connection — hard limits key on
    // the connection, so a second connection with the same clientId is a
    // separate player here and can neither be busy because of it nor block it.
    const twin =
      conn.clientId !== undefined ? this.findGraceEntryByClientId(conn.clientId) : undefined;
    const team = await this.validateTeam(req.team);
    if (!team.ok) {
      this.queueError(conn, 'team', team.reason);
      return;
    }
    // Double-queue race (REVIEW-OS-W2-security m2): the checks above ran
    // before the `await`; re-check now that no other frame enqueued us.
    if (this.findEntry(conn) !== undefined || this.inPendingMatch(conn)) {
      this.queueError(conn, 'busy');
      return;
    }
    const now = this.scheduler.now();
    let entry: QueueEntry;
    if (twin !== undefined) {
      // Grace rejoin: the dropped entry keeps its place and waiting time,
      // even when the player now picks a different mode / format.
      this.removeFromQueue(twin);
      this.publishCount(twin.mode, twin.format);
      entry = {
        ...twin,
        conn,
        team: team.team,
        mode: req.mode,
        format: req.format,
        lastAliveAt: now,
        lastStatusAt: now,
        droppedAt: undefined,
      };
    } else {
      entry = {
        conn,
        clientId: conn.clientId,
        team: team.team,
        mode: req.mode,
        format: req.format,
        joinedAt: now,
        lastAliveAt: now,
        lastStatusAt: now,
        prompted: false,
      };
    }
    this.queueOf(entry).push(entry);
    this.sendSearching(entry, false);
    this.lobby.setPlayerStatus(conn, 'searching', { mode: entry.mode, format: entry.format, since: entry.joinedAt });
    this.publishCount(entry.mode, entry.format);
    MatchmakingService.log.info('join', 'player queued', {
      mode: entry.mode,
      format: entry.format,
      queue: this.queueOf(entry).length,
    });
    this.tryMatch(entry.mode, entry.format);
  }

  /** `queueLeave`; answers `queueStatus { state: 'idle' }`. */
  leave(conn: Connection): void {
    const entry = this.findEntry(conn);
    if (entry) {
      this.removeFromQueue(entry);
      this.lobby.setPlayerStatus(conn, 'lobby');
      this.publishCount(entry.mode, entry.format);
      MatchmakingService.log.info('leave', 'player left the queue', { mode: entry.mode, format: entry.format });
    }
    conn.send({ v: PROTOCOL_VERSION, t: 'queueStatus', state: 'idle' });
  }

  /** The gateway (W2-A) calls this on every `pong` / activity of a connection. */
  markAlive(conn: Connection): void {
    const entry = this.findEntry(conn);
    if (entry) entry.lastAliveAt = this.scheduler.now();
  }

  /** The gateway calls this when a connection's socket closes. */
  connectionClosed(conn: Connection): void {
    for (const match of [...this.pending]) {
      if (match.entries[0].conn === conn || match.entries[1].conn === conn) {
        this.cancelPendingMatch(match, conn);
        return;
      }
    }
    const entry = this.findEntry(conn);
    if (entry) {
      entry.droppedAt = this.scheduler.now();
      this.lobby.setPlayerStatus(conn, 'lobby');
      this.publishCount(entry.mode, entry.format);
      MatchmakingService.log.info('connectionClosed', 'queued player dropped, grace started', {
        mode: entry.mode,
        format: entry.format,
      });
    }
  }

  // --- queue bookkeeping ---------------------------------------------------------

  private queueOf(entry: { mode: OnlineMode; format: BattleFormat }): QueueEntry[] {
    const key = queueKey(entry.mode, entry.format);
    let queue = this.queues.get(key);
    if (!queue) {
      queue = [];
      this.queues.set(key, queue);
    }
    return queue;
  }

  private findEntry(conn: Connection): QueueEntry | undefined {
    for (const queue of this.queues.values()) {
      const entry = queue.find((candidate) => candidate.conn === conn);
      if (entry) return entry;
    }
    return undefined;
  }

  /** The dropped (grace) entry waiting for this clientId, if any. */
  private findGraceEntryByClientId(clientId: string): QueueEntry | undefined {
    for (const queue of this.queues.values()) {
      const entry = queue.find((candidate) => candidate.clientId === clientId && candidate.droppedAt !== undefined);
      if (entry) return entry;
    }
    return undefined;
  }

  private removeFromQueue(entry: QueueEntry): void {
    const queue = this.queues.get(queueKey(entry.mode, entry.format));
    if (!queue) return;
    const index = queue.indexOf(entry);
    if (index >= 0) queue.splice(index, 1);
  }

  private inPendingMatch(conn: Connection): boolean {
    for (const match of this.pending) {
      if (match.entries.some((entry) => entry.conn === conn)) return true;
    }
    return false;
  }

  private publishCount(mode: OnlineMode, format: BattleFormat): void {
    const queue = this.queues.get(queueKey(mode, format)) ?? [];
    const count = queue.filter((entry) => entry.droppedAt === undefined).length;
    this.lobby.setQueueCount(mode, format, count);
  }

  /** Number of live (non-grace) entries of a queue, for status messages. */
  private searchingCount(entry: QueueEntry): number {
    return this.queueOf(entry).filter((candidate) => candidate.droppedAt === undefined).length;
  }

  // --- messages --------------------------------------------------------------------

  private sendSearching(entry: QueueEntry, requeued: boolean): void {
    const status: QueueStatusMessage = {
      v: PROTOCOL_VERSION,
      t: 'queueStatus',
      state: 'searching',
      mode: entry.mode,
      format: entry.format,
      waitingSince: entry.joinedAt,
      searchingCount: this.searchingCount(entry),
      ...(requeued ? { requeued: true } : {}),
    };
    entry.conn.send(status);
  }

  /** The 3-minute "Noch niemand gefunden. Weiter suchen?" prompt. */
  private sendPrompt(entry: QueueEntry): void {
    const status: QueueStatusMessage = {
      v: PROTOCOL_VERSION,
      t: 'queueStatus',
      state: 'searching',
      mode: entry.mode,
      format: entry.format,
      waitingSince: entry.joinedAt,
      searchingCount: this.searchingCount(entry),
      prompt: true,
    };
    entry.conn.send(status);
  }

  private queueError(conn: Connection, reason: QueueErrorMessage['reason'], details?: string): void {
    conn.send({ v: PROTOCOL_VERSION, t: 'queueError', reason, ...(details !== undefined ? { details } : {}) });
  }

  // --- tick ------------------------------------------------------------------------

  /** One scheduler tick: expiries, prompts, periodic status, matching. */
  private tick(): void {
    const now = this.scheduler.now();
    for (const queue of [...this.queues.values()]) {
      for (const entry of [...queue]) {
        if (entry.droppedAt !== undefined) {
          if (now - entry.droppedAt >= this.options.graceMs) {
            this.removeFromQueue(entry);
            this.publishCount(entry.mode, entry.format);
            MatchmakingService.log.info('tick', 'grace expired, entry removed', {
              mode: entry.mode,
              format: entry.format,
            });
          }
          continue;
        }
        if (now - entry.joinedAt >= this.options.timeoutMs) {
          this.removeFromQueue(entry);
          entry.conn.send({ v: PROTOCOL_VERSION, t: 'queueStatus', state: 'timeout' });
          this.lobby.setPlayerStatus(entry.conn, 'lobby');
          this.publishCount(entry.mode, entry.format);
          MatchmakingService.log.info('tick', 'search timed out', { mode: entry.mode, format: entry.format });
          continue;
        }
        if (!entry.prompted && now - entry.joinedAt >= this.options.promptMs) {
          entry.prompted = true;
          this.sendPrompt(entry);
        }
        if (now - entry.lastStatusAt >= this.options.statusIntervalMs) {
          entry.lastStatusAt = now;
          this.sendSearching(entry, false);
        }
      }
    }
    for (const [key, queue] of [...this.queues.entries()]) {
      if (queue.length > 0) {
        const [mode, format] = key.split('/') as [OnlineMode, BattleFormat];
        this.tryMatch(mode, format);
      }
    }
  }

  // --- matching ----------------------------------------------------------------------

  /** Player identity is alive when it pinged within the liveness window. */
  private alive(entry: QueueEntry, now: number): boolean {
    return entry.droppedAt === undefined && now - entry.lastAliveAt <= this.options.livenessMs;
  }

  /** Two identities just matched against each other (mutual check). */
  private isRecentPair(a: string, b: string): boolean {
    return this.lastOpponent.get(a) === b && this.lastOpponent.get(b) === a;
  }

  /**
   * FIFO matching: the oldest alive entries pair first, skipping self-matches
   * and — while anyone else waits — pairs that just played each other. Keeps
   * pairing while the queue has enough live entries (4 waiting → 2 matches).
   * The scan pairs on sight without materialising every candidate pair
   * (REVIEW-OS-W2-security m5).
   */
  private tryMatch(mode: OnlineMode, format: BattleFormat): void {
    for (;;) {
      const now = this.scheduler.now();
      const queue = this.queueOf({ mode, format });
      const alive = queue
        .filter((entry) => this.alive(entry, now))
        .sort((a, b) => a.joinedAt - b.joinedAt);
      let pair: [QueueEntry, QueueEntry] | undefined;
      let fallback: [QueueEntry, QueueEntry] | undefined;
      for (let i = 0; i < alive.length && pair === undefined; i++) {
        for (let j = i + 1; j < alive.length; j++) {
          const a = alive[i]!;
          const b = alive[j]!;
          if (identityOf(a.conn) === identityOf(b.conn)) continue;
          if (fallback === undefined) fallback = [a, b];
          if (this.isRecentPair(identityOf(a.conn), identityOf(b.conn))) continue;
          pair = [a, b];
          break;
        }
      }
      // While anyone else waits, recent pairs are skipped; alone in the queue
      // a rematch is allowed.
      pair ??= fallback;
      if (!pair) return;
      this.removeFromQueue(pair[0]);
      this.removeFromQueue(pair[1]);
      this.lastOpponent.set(identityOf(pair[0].conn), identityOf(pair[1].conn));
      this.lastOpponent.set(identityOf(pair[1].conn), identityOf(pair[0].conn));
      this.publishCount(mode, format);
      void this.formMatch(pair[0], pair[1], { mode, format });
    }
  }

  /** Creates the private room, sends `matchFound`, runs the countdown. */
  private async formMatch(a: QueueEntry, b: QueueEntry, opts: PrivateMatchOptions): Promise<void> {
    try {
      const room = await this.rooms.createPrivateMatch(a.conn, b.conn, {
        ...opts,
        // The validated teams travel with the match (REVIEW-OS-W2-code M3).
        teams: { a: a.team, b: b.team },
      });
      const found = this.matchFoundMessage(a, b, opts, room);
      const match: PendingMatch = {
        room,
        countdown: () => {},
        entries: [a, b],
      };
      match.countdown = this.scheduler.after(this.options.countdownMs, () =>
        this.guarded('countdown', () => {
          // Countdown survived: the room auto-starts the battle from the
          // handed-over teams (REVIEW-OS-W2-code M3).
          this.pending.delete(match);
          room.startMatch?.();
          MatchmakingService.log.info('formMatch', 'countdown finished, battle starting', {
            room: room.code,
          });
        }),
      );
      this.pending.add(match);
      a.conn.send(found);
      b.conn.send(found);
      this.lobby.setPlayerStatus(a.conn, 'room');
      this.lobby.setPlayerStatus(b.conn, 'room');
      MatchmakingService.log.info('formMatch', 'match found', { room: room.code, mode: opts.mode });
    } catch (err) {
      MatchmakingService.log.error('formMatch', 'private room creation failed', { err, mode: opts.mode });
      // Both go back to the front (their waiting time is preserved).
      this.queueOf(a).unshift(a);
      this.queueOf(b).unshift(b);
      this.sendSearching(a, true);
      this.sendSearching(b, true);
      this.lobby.setPlayerStatus(a.conn, 'searching', { mode: a.mode, format: a.format, since: a.joinedAt });
      this.lobby.setPlayerStatus(b.conn, 'searching', { mode: b.mode, format: b.format, since: b.joinedAt });
      this.publishCount(opts.mode, opts.format);
    }
  }

  private matchFoundMessage(
    a: QueueEntry,
    b: QueueEntry,
    opts: PrivateMatchOptions,
    room: RoomHandle,
  ): MatchFoundMessage {
    const playerOf = (entry: QueueEntry, index: number): MatchFoundMessage['players'][number] => {
      const player = this.lobby.playerOf(entry.conn) ?? { id: entry.conn.id, name: entry.conn.profile.name, avatarId: entry.conn.profile.avatarId };
      return {
        playerId: player.id,
        name: player.name,
        avatarId: player.avatarId,
        side: opts.mode === 'coop' || index === 0 ? 'player' : 'opponent',
      };
    };
    // Coop: the server-rolled NPC the room will play (REVIEW-OS-W2-code M3).
    const npc = opts.mode === 'coop' && room.npcTrainer !== undefined
      ? { name: room.npcTrainer.name ?? room.npcTrainer.avatarId, avatarId: room.npcTrainer.avatarId }
      : undefined;
    return {
      v: PROTOCOL_VERSION,
      t: 'matchFound',
      roomCode: room.code,
      mode: opts.mode,
      format: opts.format,
      players: [playerOf(a, 0), playerOf(b, 1)],
      ...(npc !== undefined ? { npc } : {}),
      startsInMs: this.options.countdownMs,
    };
  }

  /**
   * A player dropped during the countdown: cancel the match, close the room,
   * requeue the partner at the front (original waiting time kept).
   */
  private cancelPendingMatch(match: PendingMatch, dropped: Connection): void {
    match.countdown();
    this.pending.delete(match);
    match.room.close('match-cancelled');
    const survivor = match.entries[0].conn === dropped ? match.entries[1] : match.entries[0];
    this.queueOf(survivor).unshift(survivor);
    this.sendSearching(survivor, true);
    this.lobby.setPlayerStatus(survivor.conn, 'searching', {
      mode: survivor.mode,
      format: survivor.format,
      since: survivor.joinedAt,
    });
    this.publishCount(survivor.mode, survivor.format);
    MatchmakingService.log.info('cancelPendingMatch', 'countdown drop, partner requeued', {
      room: match.room.code,
    });
  }
}
