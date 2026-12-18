/**
 * Shared fakes for the W2-C specs (node:test, tsx): a manual scheduler, fake
 * connections / room factories, a seeded PRNG and the client-side lobby model
 * that the property spec drives against the service.
 */

import assert from 'node:assert/strict';
import type { BattleFormat } from '../../../src/app/core/battle/battle-format';
import type { OnlineMode } from '../../src/contracts';
import type {
  LobbyDeltaMessage,
  LobbyPlayer,
  LobbyRoom,
  LobbySnapshotMessage,
} from '../../../src/app/core/multiplayer/protocol-online';
import type {
  Connection,
  CreateRoomOptions,
  PlayerProfile,
  PrivateMatchOptions,
  RoomFactory,
  RoomHandle,
  RoomSummary,
  RoomVisibility,
} from '../../src/contracts';
import type { Scheduler } from '../../src/lobby/clock';

// --- scheduler -----------------------------------------------------------------

/**
 * Deterministic scheduler: time only moves when a spec calls
 * {@link ManualScheduler.advance}, which runs the due tasks in order and lets
 * pending promise chains settle between them.
 */
export class ManualScheduler implements Scheduler {
  private time = 0;
  private seq = 0;
  private readonly tasks = new Map<number, { at: number; interval?: number; fn: () => void }>();

  now(): number {
    return this.time;
  }

  every(intervalMs: number, fn: () => void): () => void {
    const id = ++this.seq;
    this.tasks.set(id, { at: this.time + intervalMs, interval: intervalMs, fn });
    return () => this.tasks.delete(id);
  }

  after(delayMs: number, fn: () => void): () => void {
    const id = ++this.seq;
    this.tasks.set(id, { at: this.time + delayMs, fn });
    return () => this.tasks.delete(id);
  }

  /** Advances the clock by `ms`, running every task that becomes due. */
  async advance(ms: number): Promise<void> {
    const until = this.time + ms;
    for (;;) {
      const due = [...this.tasks.entries()]
        .filter(([, task]) => task.at <= until)
        .sort((a, b) => a[1].at - b[1].at || a[0] - b[0]);
      if (due.length === 0) break;
      const [id, task] = due[0]!;
      this.time = Math.max(this.time, task.at);
      this.tasks.delete(id);
      if (task.interval !== undefined) {
        this.tasks.set(id, { at: task.at + task.interval, interval: task.interval, fn: task.fn });
      }
      task.fn();
      await drainMicrotasks();
    }
    this.time = until;
  }
}

/** Lets pending promise chains (async joins / match creation) settle. */
export async function drainMicrotasks(): Promise<void> {
  for (let i = 0; i < 5; i++) {
    await new Promise<void>((resolve) => setImmediate(resolve));
  }
}

/** Seeded PRNG (mulberry32); deterministic specs without global Math.random state. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// --- connections -----------------------------------------------------------------

export interface FakeConnectionOptions {
  name?: string;
  avatarId?: string;
  clientId?: string;
  /** Model label: makes the connection an AI player (see `PlayerProfile.ai`). */
  aiModel?: string;
  /** Nickname of a signed-in account: the profile is then not a guest. */
  signedInName?: string;
}

/** A `Connection` that records everything it receives. */
export class FakeConnection implements Connection {
  static next = 1;
  readonly id: string;
  readonly ip = '127.0.0.1';
  clientId: string | undefined;
  profile: PlayerProfile;
  readonly sent: unknown[] = [];
  closeCalls: { code: number; reason: string }[] = [];

  constructor(options: FakeConnectionOptions = {}) {
    this.id = `c-${FakeConnection.next++}`;
    this.clientId = options.clientId;
    this.profile = {
      name: options.signedInName ?? options.name ?? 'Gast',
      avatarId: options.avatarId ?? 'red',
      guest: options.signedInName === undefined,
      ...(options.aiModel === undefined ? {} : { ai: { model: options.aiModel } }),
    };
  }

  updateProfile(name: string, avatarId: string): void {
    this.profile = { ...this.profile, name, avatarId };
  }

  send(msg: unknown): void {
    this.sent.push(msg);
  }

  close(code: number, reason: string): void {
    this.closeCalls.push({ code, reason });
  }

  /** Every recorded message of one wire type. */
  ofType<T extends { t: string }>(t: T['t']): T[] {
    return this.sent.filter((msg): msg is T => (msg as { t?: string }).t === t);
  }

  /** The last recorded message of one wire type. */
  lastOfType<T extends { t: string }>(t: T['t']): T {
    const all = this.ofType<T>(t);
    assert.ok(all.length > 0, `connection ${this.id} never received a ${t} message`);
    return all[all.length - 1]!;
  }
}

// --- rooms -------------------------------------------------------------------------

/** A `RoomHandle` that only records its close calls. */
export class FakeRoomHandle implements RoomHandle {
  readonly code: string;
  closeReasons: string[] = [];

  constructor(code: string) {
    this.code = code;
  }

  get mode(): OnlineMode {
    return 'pvp-1v1';
  }

  get format(): BattleFormat {
    return 'singles';
  }

  get visibility(): RoomVisibility {
    return 'private';
  }

  summary(): RoomSummary {
    return {
      code: this.code,
      mode: 'pvp-1v1',
      format: 'singles',
      visibility: 'private',
      status: 'running',
      seatsTaken: 2,
      seatsTotal: 2,
      seats: [],
    };
  }

  attach(): void {}

  detach(): void {}

  handle(): void {}

  close(reason: string): void {
    this.closeReasons.push(reason);
  }
}

export interface FakeCreateRecord {
  owner: Connection;
  opts: CreateRoomOptions;
}

export interface FakeMatchRecord {
  a: Connection;
  b: Connection;
  opts: PrivateMatchOptions;
  handle: FakeRoomHandle;
}

/** A `RoomFactory` that records every call and returns fake handles. */
export class FakeRoomFactory implements RoomFactory {
  readonly createdRooms: FakeCreateRecord[] = [];
  readonly createdMatches: FakeMatchRecord[] = [];
  /** Make the next `createPrivateMatch` reject (once). */
  failNext = false;
  private counter = 0;

  async createRoom(owner: Connection, opts: CreateRoomOptions): Promise<RoomHandle> {
    const handle = new FakeRoomHandle(`R${++this.counter}`);
    this.createdRooms.push({ owner, opts });
    return handle;
  }

  async createPrivateMatch(a: Connection, b: Connection, opts: PrivateMatchOptions): Promise<RoomHandle> {
    if (this.failNext) {
      this.failNext = false;
      throw new Error('room creation failed');
    }
    const handle = new FakeRoomHandle(`M${++this.counter}`);
    this.createdMatches.push({ a, b, opts, handle });
    return handle;
  }
}

// --- summaries -----------------------------------------------------------------------

export interface SummaryOptions {
  code: string;
  mode?: OnlineMode;
  format?: BattleFormat;
  visibility?: RoomVisibility;
  status?: 'open' | 'running' | 'finished';
  seatsTaken?: number;
  seatsTotal?: number;
}

/** A `RoomSummary` with two named seats; the creator sits first. */
export function makeSummary(options: SummaryOptions): RoomSummary {
  const seatsTotal = options.seatsTotal ?? 2;
  return {
    code: options.code,
    mode: options.mode ?? 'pvp-1v1',
    format: options.format ?? 'singles',
    visibility: options.visibility ?? 'public',
    status: options.status ?? 'open',
    seatsTaken: options.seatsTaken ?? 1,
    seatsTotal,
    seats: [
      { playerId: `owner-${options.code}`, name: `Besitzer ${options.code}`, avatarId: 'red', connected: true },
      { playerId: `guest-${options.code}`, name: `Gast ${options.code}`, avatarId: 'blue', connected: true },
    ].slice(0, seatsTotal),
  };
}

// --- client-side lobby model ------------------------------------------------------------

/**
 * What a client sees after applying the lobby messages in order: upserts by
 * id / code, then removals; a delta whose revision is not `lastRev + 1` is a
 * gap (the client asks for a fresh snapshot via `enterLobby`).
 */
export class LobbyClientModel {
  readonly players = new Map<string, LobbyPlayer>();
  readonly rooms = new Map<string, LobbyRoom>();
  lastRev: number | undefined;
  gaps = 0;

  applySnapshot(msg: LobbySnapshotMessage): void {
    this.players.clear();
    this.rooms.clear();
    for (const player of msg.players) this.players.set(player.id, player);
    for (const room of msg.rooms) this.rooms.set(room.code, room);
    this.lastRev = msg.rev;
  }

  applyDelta(msg: LobbyDeltaMessage): 'applied' | 'gap' {
    if (this.lastRev === undefined || msg.rev !== this.lastRev + 1) {
      this.gaps++;
      return 'gap';
    }
    for (const player of msg.playersAdded ?? []) this.players.set(player.id, player);
    for (const player of msg.playersUpdated ?? []) this.players.set(player.id, player);
    for (const id of msg.playersRemoved ?? []) this.players.delete(id);
    for (const room of msg.roomsAdded ?? []) this.rooms.set(room.code, room);
    for (const room of msg.roomsUpdated ?? []) this.rooms.set(room.code, room);
    for (const code of msg.roomsRemoved ?? []) this.rooms.delete(code);
    this.lastRev = msg.rev;
    return 'applied';
  }

  /** Sorted comparable view of the players (ids are unique). */
  sortedPlayers(): LobbyPlayer[] {
    return [...this.players.values()].sort((a, b) => a.id.localeCompare(b.id));
  }

  /** Sorted comparable view of the rooms (codes are unique). */
  sortedRooms(): LobbyRoom[] {
    return [...this.rooms.values()].sort((a, b) => a.code.localeCompare(b.code));
  }
}
