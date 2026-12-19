import { Injectable, inject, signal } from '@angular/core';
import { Side, Slot, otherSide } from '../../../core/battle/battle-format';
import { EventPlayer } from '../../../core/battle/engine/event-player';
import { SlotRef, ViewPatch } from '../../../core/battle/engine/events';
import { Perspective } from '../../../core/battle/engine/perspective';
import { SpectatorPerspective } from '../../../core/battle/engine/spectator-perspective';
import { LogLine } from '../../../core/battle/log-line';
import { MOVE_LIBRARY, Move } from '../../../core/models/move.model';
import { AudioService } from '../../../core/services/audio.service';
import { GameNameService } from '../../../core/services/game-name.service';
import { ReplayStoreService } from '../../../core/services/replay-store.service';
import { ReplayIndex, ReplayKeyframe } from '../../../core/replay/replay-index';
import { ReplayPresenter, ReplaySpeed } from '../../../core/replay/replay-presenter';
import type { SavedReplay } from '../../../core/replay/replay.model';
import { BATTLE_PRESENTER } from './dom-presenter.service';
import { BattleStateService } from './battle-state.service';

/**
 * One playback's view: it tracks the round the played events carry (for the
 * control bar) and, once retired by a jump, writes nothing into the shared
 * state any more, exactly like a switched-away spectator's view.
 */
class PlaybackView extends Perspective {
  private retired = false;

  constructor(
    private readonly base: Perspective,
    private readonly onTurn: (turn: number) => void,
  ) {
    super('player', () => ''); // every used member is delegated below
  }

  retire(): void {
    this.retired = true;
  }

  override view(patch: ViewPatch): ViewPatch {
    if (this.retired) return {};
    const out = this.base.view(patch);
    if (typeof patch.turn === 'number') this.onTurn(patch.turn);
    return out;
  }

  override ref(ref: SlotRef): Slot | null {
    return this.base.ref(ref);
  }

  /** The log book rebuild tells its lines from the recording device's seat. */
  override line(line: LogLine): LogLine {
    return this.base.line(line);
  }
}

/**
 * The battle page's third flow (next to the engine wiring and the
 * `SpectatorFlow`): a saved replay played back from `ReplayStoreService`.
 * Sets the page up from the replay's header (format, background, trainers,
 * music), then feeds the recorded events into an `EventPlayer` in front of
 * the page's presenter, seen through the recording viewer's `Perspective`.
 *
 * Jumping (the control bar's round buttons and slider) builds a fresh
 * player around the round's keyframe (`ReplayIndex`); the old playback's
 * view and presenter retire first, so its pump writes nothing more into
 * the state.
 */
@Injectable()
export class ReplayFlow {
  private readonly state = inject(BattleStateService);
  private readonly dom = inject(BATTLE_PRESENTER);
  private readonly replays = inject(ReplayStoreService);
  private readonly audio = inject(AudioService);
  private readonly gn = inject(GameNameService);

  private replay: SavedReplay | null = null;
  private index: ReplayIndex | null = null;
  private player: EventPlayer | null = null;
  private presenter: ReplayPresenter | null = null;
  private view: PlaybackView | null = null;
  /** The recording viewer's perspective, without the round tracking. */
  private perspective: Perspective | null = null;
  private readonly moves = new Map<string, Move | undefined>();

  /** The round the playback stands on (0 = before the first round). */
  readonly round = signal(0);
  /** The recording's highest round. */
  readonly rounds = signal(0);
  /** True while the control bar paused the playback. */
  readonly paused = signal(false);
  /** The playback speed (1x, 2x or 4x). */
  readonly speed = signal<ReplaySpeed>(1);
  /** True for a spectator's recording: the result line names the winner. */
  readonly spectatorReplay = signal(false);
  /** The trainer at the bottom of the field, as the recording device saw it. */
  readonly playerName = signal('');
  readonly playerAvatar = signal('');

  /** Load a replay and set the page up from its header; false when unknown. */
  async start(id: string): Promise<boolean> {
    const replay = await this.replays.load(id);
    if (!replay) return false;
    this.replay = replay;
    this.index = ReplayIndex.build(replay.events);
    this.rounds.set(this.index.rounds);
    const { header } = replay;
    const bottom: Side = header.viewer.role === 'spectator' ? (header.viewer.watched ?? header.viewer.side) : header.viewer.side;
    this.spectatorReplay.set(header.viewer.role === 'spectator');
    this.playerName.set(header.trainers[bottom].name);
    this.playerAvatar.set(header.trainers[bottom].avatarId);
    this.setupState();
    return true;
  }

  /** Play the recording from the beginning (the VS intro is already past). */
  beginFight(): void {
    const index = this.index;
    if (!index) return;
    this.state.isAnimating.set(true);
    this.playFrom(index.keyframes[0]);
  }

  /** Hold the next call (the one playing finishes first). */
  togglePlay(): void {
    this.paused.update((paused) => !paused);
    if (!this.presenter) return;
    if (this.paused()) this.presenter.pause();
    else this.presenter.play();
  }

  /** 1x → 2x → 4x → 1x. */
  cycleSpeed(): void {
    const next: ReplaySpeed = this.speed() === 1 ? 2 : this.speed() === 2 ? 4 : 1;
    this.speed.set(next);
    this.presenter?.setSpeed(next);
  }

  /** Jump to a round (0 = the beginning); forwards and backwards alike. */
  jumpTo(turn: number): Promise<void> {
    const keyframe = this.index?.keyframeForTurn(turn);
    if (!keyframe || !this.replay) return Promise.resolve();
    this.playFrom(keyframe);
    return this.player!.played(this.lastSeq());
  }

  prevRound(): void {
    void this.jumpTo(Math.max(0, this.round() - 1));
  }

  nextRound(): void {
    void this.jumpTo(Math.min(this.rounds(), this.round() + 1));
  }

  /** "Nochmal ansehen": the page shows the VS intro again, then it replays. */
  restart(): void {
    if (this.replay) this.setupState();
  }

  /** A spectator recording's result line ("X hat gewonnen!"); null otherwise. */
  resultText(outcome: 'win' | 'loss' | null): LogLine | null {
    return this.perspective instanceof SpectatorPerspective ? this.perspective.result(outcome) : null;
  }

  /** The page goes away (or back to the list): freeze the playback. */
  dispose(): void {
    this.retirePlayback();
    this.player = null;
    this.presenter = null;
    this.view = null;
  }

  // --- internals ---------------------------------------------------------

  /** The state a playback starts from: header data, fresh menu, the music. */
  private setupState(): void {
    const { header } = this.replay!;
    const s = this.state;
    this.retirePlayback();
    s.reseed(header.seed);
    s.format.set(header.format);
    if (header.background) s.background.set(header.background);
    s.npcAvatarId.set(header.trainers.opponent.avatarId);
    s.npcNameOverride.set(header.trainers.opponent.name);
    s.outcome.set(null);
    s.log.set(null);
    s.logBook.clear();
    s.turnCount = 0;
    s.resetMenu();
    s.isAnimating.set(false);
    s.phase.set('intro');
    this.round.set(0);
    this.paused.set(false);
    this.speed.set(1);
    if (header.music) this.audio.playMusicTrack(header.music);
    this.buildPerspective();
  }

  /** The recording viewer's perspective over the host's point of view. */
  private buildPerspective(): void {
    const { viewer, trainers } = this.replay!.header;
    const watched: Side = viewer.watched ?? viewer.side;
    const npcSide = otherSide(watched);
    const npc = () => trainers[npcSide].name;
    const partner = trainers[watched].partner ? () => trainers[watched].partner!.name : null;
    this.perspective =
      viewer.role === 'spectator'
        ? new SpectatorPerspective(watched, npc, partner, () => trainers[watched].name)
        : new Perspective(viewer.side, npc, partner);
  }

  /** Play from `keyframe` on: a fresh player, the old playback retired. */
  private playFrom(keyframe: ReplayKeyframe): void {
    const replay = this.replay!;
    const s = this.state;
    this.retirePlayback();
    const presenter = new ReplayPresenter(this.dom);
    if (this.paused()) presenter.pause();
    presenter.setSpeed(this.speed());
    const view = new PlaybackView(this.perspective!, (turn) => this.round.set(turn));
    const player = new EventPlayer(
      s,
      presenter,
      view,
      (id) => this.moveFor(id),
      (dexId, name) => this.gn.species(dexId, name),
    );
    // The event log is rebuilt up to the keyframe from the same fold; the
    // playback's own lines continue it from there.
    s.logBook.clear();
    for (let i = 0; i < keyframe.index; i++) {
      const patch = replay.events[i].patch;
      if (patch?.log) s.logBook.record(view.line(patch.log), patch.turn ?? 0);
    }
    player.reset(keyframe.view, keyframe.seq);
    for (let i = keyframe.index; i < replay.events.length; i++) player.push(replay.events[i]);
    this.presenter = presenter;
    this.view = view;
    this.player = player;
    this.round.set(keyframe.turn);
    // A disconnect-ended recording never reaches the result in its events:
    // the result screen shows all the same once everything has played.
    void player
      .played(this.lastSeq())
      .then(() => {
        if (this.player !== player) return;
        s.isAnimating.set(false);
        if (s.phase() !== 'result') s.phase.set('result');
      });
    void player.ended.then(() => {
      if (this.player === player) s.isAnimating.set(false);
    });
  }

  private retirePlayback(): void {
    this.view?.retire();
    this.presenter?.retire();
  }

  private lastSeq(): number {
    const events = this.replay?.events ?? [];
    return events.length ? events[events.length - 1].seq : 0;
  }

  /** A move by id, named in this device's language. */
  private moveFor(id: string): Move | undefined {
    if (!this.moves.has(id)) {
      const move = MOVE_LIBRARY.find((m) => m.showdownId === id);
      this.moves.set(id, move && { ...move, name: this.gn.move(id, move.name) });
    }
    return this.moves.get(id);
  }
}
