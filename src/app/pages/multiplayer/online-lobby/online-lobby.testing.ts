import { signal } from '@angular/core';
import type { BattleFormat } from '../../../core/battle/battle-format';
import type { Language } from '../../../core/models/language.model';
import type { LobbyPlayer, LobbyRoom, OnlineMode } from '../../../core/multiplayer/protocol-online';
import type {
  OnlineError,
  OnlineProfile,
  OnlineQueueState,
  OnlineSessionApi,
  OnlineStatus,
} from './online-session.api';

/**
 * Typed test doubles of the W3-C spec world: a fake `OnlineSessionApi` (the
 * exact OnlineSessionService surface of the W3-B brief) whose signals the
 * specs move like the service would after a lobby delta, a fake LanguageService
 * for the TS-side strings, and small player / room factories.
 */

export class FakeOnlineSession implements OnlineSessionApi {
  readonly status = signal<OnlineStatus>('online');
  readonly players = signal<LobbyPlayer[]>([]);
  readonly openRooms = signal<LobbyRoom[]>([]);
  readonly runningRooms = signal<LobbyRoom[]>([]);
  readonly queueCounts = signal<Record<string, number>>({});
  readonly queue = signal<OnlineQueueState | null>(null);
  readonly profile = signal<OnlineProfile | null>({ name: 'Testo', avatarId: 'red' });
  readonly selfId = signal<string | null>(null);
  readonly lastError = signal<OnlineError | null>(null);

  readonly calls = {
    connect: 0,
    disconnect: 0,
    profiles: [] as OnlineProfile[],
    syncProfile: 0,
    refreshAccount: 0,
    createdRooms: [] as {
      opts: { mode: OnlineMode; format: BattleFormat; visibility: 'public' | 'private' };
      team: unknown;
    }[],
    joinedRooms: [] as { code: string; team: unknown }[],
    queues: [] as { mode: OnlineMode; format: BattleFormat; team: unknown }[],
    leaveQueue: 0,
    keepSearching: 0,
  };

  /** Resolved by createRoom; a failing create surfaces via lastError. */
  nextRoomCode = 'AB2CD3';

  connect(): Promise<void> {
    this.calls.connect++;
    return Promise.resolve();
  }

  disconnect(): void {
    this.calls.disconnect++;
  }

  setProfile(name: string, avatarId: string): void {
    this.calls.profiles.push({ name, avatarId });
  }

  syncProfile(): void {
    this.calls.syncProfile++;
  }

  refreshAccount(): Promise<void> {
    this.calls.refreshAccount++;
    return Promise.resolve();
  }

  createRoom(
    opts: { mode: OnlineMode; format: BattleFormat; visibility: 'public' | 'private' },
    team: unknown
  ): Promise<string> {
    this.calls.createdRooms.push({ opts, team });
    return Promise.resolve(this.nextRoomCode);
  }

  joinRoom(code: string, team: unknown): Promise<void> {
    this.calls.joinedRooms.push({ code, team });
    return Promise.resolve();
  }

  joinQueue(mode: OnlineMode, format: BattleFormat, team: unknown): void {
    this.calls.queues.push({ mode, format, team });
  }

  leaveQueue(): void {
    this.calls.leaveQueue++;
  }

  keepSearching(): void {
    this.calls.keepSearching++;
  }
}

/** The TS-side strings of the lobby components with {{param}} interpolation. */
export class FakeLanguageService {
  constructor(
    private readonly strings: Record<string, string> = {
      'multiplayer.mode.pvp-1v1': 'PvP 1 gegen 1',
      'multiplayer.mode.coop': 'Koop gegen NPC',
      'format.singlesShort': 'Einzel',
      'format.doublesShort': 'Doppel',
      'onlineLobby.and': 'und',
      'onlineLobby.vs': 'vs',
      'onlineLobby.runningSince': 'seit {{time}}',
      'onlineLobby.searchTooltip': 'Sucht Zufallskampf: {{mode}} · {{format}} · seit {{time}}',
      'onlineLobby.aiModel': 'KI-Spieler · Modell: {{model}}',
      'onlineLobby.queue.searching': '{{count}} suchen gerade',
      'onlineLobby.queue.banner': 'Suche Kampf: {{mode}} · {{format}} … {{time}}',
    }
  ) {}

  /** The UI language (the team pick names moves in it). */
  readonly current = signal<Language>('de');

  t(key: string, params?: Record<string, unknown>): string {
    let out = this.strings[key] ?? key;
    for (const [name, value] of Object.entries(params ?? {})) {
      out = out.replaceAll(`{{${name}}}`, String(value));
    }
    return out;
  }
}

/** A player row of the lobby list with sensible defaults. */
export function lobbyPlayer(partial: Partial<LobbyPlayer> & { id: string }): LobbyPlayer {
  return {
    name: partial.id,
    avatarId: 'red',
    guest: false,
    status: 'lobby',
    ...partial,
  };
}

/** A room row of the lobby list with sensible defaults. */
export function lobbyRoom(partial: Partial<LobbyRoom> & { code: string }): LobbyRoom {
  return {
    ownerId: 'owner-1',
    ownerName: 'Rocko',
    ownerAvatarId: 'brock',
    mode: 'pvp-1v1',
    format: 'singles',
    seatsTaken: 1,
    seatsTotal: 2,
    state: 'waiting',
    ...partial,
  };
}
