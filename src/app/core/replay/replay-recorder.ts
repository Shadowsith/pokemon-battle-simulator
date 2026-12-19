import { BattleEvent, BattleView, ViewPatch } from '../battle/engine/events';
import { ReplayHeader, ReplaySummary, SavedReplay } from './replay.model';
import { replayAppInfo, replayDefaultName } from './replay-file';

/**
 * Records one battle's {@link BattleEvent}s and header while it runs. A
 * replay is only written when the player presses "Replay speichern" on the
 * result screen; until then everything stays in memory here.
 *
 * Angular-free, like the engine: the battle page feeds it and reads the
 * finished {@link SavedReplay}. Wall-clock times are kept in memory only, for
 * the summary's `durationMs`; they are not stored per event (the `wait` calls
 * carry the pacing).
 */
export class ReplayRecorder {
  /** The recording stops here (a normal battle has a few hundred events). */
  static readonly MAX_EVENTS = 20_000;

  private header: ReplayHeader | null = null;
  private events: BattleEvent[] = [];
  private truncated = false;
  private firstAt: number | null = null;
  private lastAt = 0;

  /** True once a battle's recording is under way. */
  get recording(): boolean {
    return this.header !== null;
  }

  /** True when the event limit was hit; the replay is marked "unvollständig". */
  get truncatedRecording(): boolean {
    return this.truncated;
  }

  /** Begin a fresh recording (also the rematch / second battle's reset). */
  start(header: ReplayHeader): void {
    this.header = header;
    this.events = [];
    this.truncated = false;
    this.firstAt = null;
    this.lastAt = 0;
  }

  /** Drop the recording without saving it. */
  discard(): void {
    this.header = null;
    this.events = [];
    this.truncated = false;
    this.firstAt = null;
    this.lastAt = 0;
  }

  /** One event of the battle (host point of view; `header.viewer` mirrors it). */
  record(event: BattleEvent): void {
    if (!this.header || this.truncated) return;
    if (this.events.length >= ReplayRecorder.MAX_EVENTS) {
      this.truncated = true;
      return;
    }
    const now = Date.now();
    if (this.firstAt === null) this.firstAt = now;
    this.lastAt = now;
    this.events.push(event);
  }

  /**
   * A reconnect snapshot (a guest's `EventPlayer.reset`): stored as an event
   * with the full view as its patch, so the stream stays playable without a
   * gap; events before `seq` that were never received are simply missing.
   */
  snapshot(view: BattleView, seq: number): void {
    if (!this.header || this.truncated) return;
    if (this.events.some((e) => e.seq >= seq)) return; // already past it
    this.record({ seq, call: null, patch: view as ViewPatch });
  }

  /** The header this recording started with. */
  replayHeader(): ReplayHeader | null {
    return this.header;
  }

  /** The default name of the recording: "{{player}} vs. {{opponent}}". */
  defaultName(): string {
    const trainers = this.header?.trainers;
    return trainers ? replayDefaultName(trainers.player.name, trainers.opponent.name) : '';
  }

  /**
   * The finished replay. `outcome` is from the recording viewer's side
   * (null = ended by a disconnect); the summary's rounds come from the
   * highest turn the events carried, `durationMs` from the wall clock.
   */
  build(
    outcome: 'win' | 'loss' | null,
    teams: { player: number[]; opponent: number[] },
    id: string = crypto.randomUUID(),
    createdAt: Date = new Date(),
  ): SavedReplay | null {
    const header = this.header;
    if (!header) return null;
    const summary: ReplaySummary = {
      outcome,
      rounds: this.rounds(),
      durationMs: this.firstAt === null ? 0 : Math.max(0, this.lastAt - this.firstAt),
      playerTeam: teams.player,
      opponentTeam: teams.opponent,
      truncated: this.truncated,
      bytes: 0, // filled in by toReplayFile once the envelope is serialised
    };
    return {
      id,
      name: this.defaultName(),
      createdAt: createdAt.toISOString(),
      app: replayAppInfo(),
      header,
      events: [...this.events],
      summary,
    };
  }

  /** The highest round the events carried (0 when none did). */
  private rounds(): number {
    let rounds = 0;
    for (const event of this.events) {
      const turn = event.patch?.turn ?? event.swap?.turn;
      if (typeof turn === 'number' && turn > rounds) rounds = turn;
    }
    return rounds;
  }
}
