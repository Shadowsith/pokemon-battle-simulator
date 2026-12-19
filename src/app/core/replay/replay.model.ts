import { BattleBackground } from '../battle/battle-background';
import { Side } from '../battle/battle-format';
import { BattleEvent, MultiplayerMode } from '../battle/engine/events';

/**
 * Battle replays (`docs/replay-concept.md`): the shapes of a saved replay.
 * A replay is the event stream a battle's viewer received, plus the header
 * the playback needs to rebuild the screen. Plain, serialisable data only.
 */

/**
 * Where a battle came from. Single-player modes plus every multiplayer mode;
 * the replay list uses it for its icon and filter.
 */
export type ReplayMode =
  | 'random'
  | 'custom'
  | 'cup'
  | 'gyms'
  | 'elite-four'
  | 'masters-eight'
  | 'tournament'
  | MultiplayerMode;

/** How the recording device saw the battle; picks the perspective at playback. */
export interface ReplayViewer {
  /** The recording device's own side (a spectator: the seat it joined through). */
  side: Side;
  /** The recording device's seat; null for a spectator. */
  seat: number | null;
  role: 'player' | 'guest' | 'spectator';
  /** Spectator only: the side it watched at the end of the battle. */
  watched?: Side;
}

/** One trainer as the battle showed them (names as at recording time). */
export interface ReplayTrainer {
  name: string;
  avatarId: string;
  /** Multi battles (2 vs 2, coop): the side's second trainer. */
  partner?: { name: string; avatarId: string };
}

/**
 * Everything the battle page needs before the first event, so the playback can
 * build the VS intro, the HUD and the field exactly like the recording device
 * did. Teams are not here: the first event's patch is a full `BattleView`.
 */
export interface ReplayHeader {
  mode: ReplayMode;
  format: 'singles' | 'doubles';
  viewer: ReplayViewer;
  trainers: Record<Side, ReplayTrainer>;
  /** Optional i18n-ready label (a cup's name, the gym's region and number …). */
  context?: { key: string; params?: Record<string, string | number> };
  /** The scene and time of day the battle fought in. */
  background?: BattleBackground;
  /** The track that actually played (`MUSIC_TRACKS` name). */
  music?: string;
  /** The engine seed (debug only; playback never reads it). */
  seed: string;
  /** `PROTOCOL_VERSION` of the event contract at recording time. */
  protocol: number;
}

/** Derived numbers for the replay list, computed once when the replay is saved. */
export interface ReplaySummary {
  /** From the recording viewer's perspective; null = ended by a disconnect. */
  outcome: 'win' | 'loss' | null;
  rounds: number;
  /** Recorded wall-clock time from the first to the last event. */
  durationMs: number;
  /** National dex numbers of both parties, for the sprite row. */
  playerTeam: number[];
  opponentTeam: number[];
  /** True when recording stopped at `ReplayRecorder.MAX_EVENTS`. */
  truncated: boolean;
  /** Size of the serialised file in bytes. */
  bytes: number;
}

/** The app that recorded the replay (informational, shown in the details). */
export interface ReplayAppInfo {
  version: string;
  /** The shell the recording ran in (web / android / ios / electron). */
  build: string;
}

/** One stored replay: header, events and summary, keyed by `id`. */
export interface SavedReplay {
  /** UUID, also the storage key. */
  id: string;
  /** Editable by the player; the default comes from the header's trainers. */
  name: string;
  createdAt: string;
  app: ReplayAppInfo;
  header: ReplayHeader;
  events: BattleEvent[];
  summary: ReplaySummary;
}

/** The small record the replay list shows; `events` stays unloaded. */
export interface ReplayIndexEntry {
  id: string;
  name: string;
  createdAt: string;
  header: ReplayHeader;
  summary: ReplaySummary;
  app: ReplayAppInfo;
}
