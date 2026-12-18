import { InjectionToken, type Signal } from '@angular/core';
import type { BattleFormat } from '../../../core/battle/battle-format';
import type { LobbyPlayer, LobbyRoom, OnlineMode } from '../../../core/multiplayer/protocol-online';

/**
 * The online lobby UI runs against the public API of `OnlineSessionService`
 * (plan online-server.md, W3-B). That service is built in parallel in
 * `core/multiplayer/online-session.service.ts`; this interface mirrors its
 * public surface exactly, so the page and its components (and their specs,
 * which use a typed double) stay independent of the file while it lands.
 * `online-session-provider.ts` binds the real service to the token.
 */

export type OnlineStatus = 'offline' | 'connecting' | 'online' | 'reconnecting' | 'outdated';

/**
 * A lobby error to show: an i18n key (`onlineLobby.error.*`) with its params,
 * translated by the page in the UI language.
 */
export interface OnlineError {
  key: string;
  params?: Record<string, string>;
}

/** The active random battle search (null while idle). */
export interface OnlineQueueState {
  mode: OnlineMode;
  format: BattleFormat;
  since: number;
  /** Set by the service after 3 minutes without a match. */
  prompt: boolean;
}

/** The local player as the server knows them. */
export interface OnlineProfile {
  name: string;
  avatarId: string;
}

export interface OnlineSessionApi {
  status: Signal<OnlineStatus>;
  players: Signal<LobbyPlayer[]>;
  openRooms: Signal<LobbyRoom[]>;
  runningRooms: Signal<LobbyRoom[]>;
  /** Keyed `"<mode>/<format>"`, e.g. `"pvp-1v1/singles"`. */
  queueCounts: Signal<Record<string, number>>;
  queue: Signal<OnlineQueueState | null>;
  profile: Signal<OnlineProfile | null>;
  /** This device's own entry in `players` (null until it is listed). */
  selfId: Signal<string | null>;
  /** The last error as an i18n key + params; the page translates it. */
  lastError: Signal<OnlineError | null>;
  connect(): Promise<void>;
  disconnect(): void;
  /** Stores name + sprite in the settings (the guest profile) and sends them. */
  setProfile(name: string, avatarId: string): void;
  /** Sends the settings' profile if it changed since it was last sent. */
  syncProfile(): void;
  /** Reconnects so the server picks up a changed account (sign-in / sign-out). */
  refreshAccount(): Promise<void>;
  createRoom(
    opts: { mode: OnlineMode; format: BattleFormat; visibility: 'public' | 'private' },
    team: unknown
  ): Promise<string>;
  joinRoom(code: string, team: unknown): Promise<void>;
  joinQueue(mode: OnlineMode, format: BattleFormat, team: unknown): void;
  leaveQueue(): void;
  keepSearching(): void;
}

export const ONLINE_SESSION = new InjectionToken<OnlineSessionApi>('ONLINE_SESSION');
