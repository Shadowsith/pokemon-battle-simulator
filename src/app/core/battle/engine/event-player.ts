import { Move } from '../../models/move.model';
import { BattlePokemon } from '../../models/pokemon.model';
import { Slot } from '../battle-format';
import { BattleState } from './battle-state';
import { applyView } from './battle-view';
import { BattleEvent, BattleView, PresenterCall, SlotRef, ViewPatch } from './events';
import { Perspective } from './perspective';
import { BattlePresenter } from './presenter';

/**
 * A guest's side of a battle: plays the host's {@link BattleEvent}s in order
 * on the guest's own presenter. Each event's view patch goes into the
 * guest's state first (seen from its {@link Perspective}), then its call
 * plays, so the screen always shows what the host showed at that moment.
 * Events arriving while one plays are queued; repeats are dropped.
 */
export class EventPlayer {
  private readonly queue: BattleEvent[] = [];
  private queuedSeq = 0;
  private playedSeq = 0;
  private playing = false;
  private waiters: { seq: number; resolve: () => void }[] = [];
  private endResolve: (() => void) | null = null;

  /** Resolves once an event brings the battle to its result. */
  readonly ended = new Promise<void>((resolve) => (this.endResolve = resolve));

  constructor(
    private readonly state: BattleState,
    private readonly presenter: BattlePresenter,
    private readonly view: Perspective,
    private readonly moveFor: (id: string) => Move | undefined,
    /** A species name in this device's language (team names arrive in the host's). */
    private readonly speciesName: (dexId: number, fallback: string) => string = (_id, name) => name,
  ) {}

  push(event: BattleEvent): void {
    if (event.seq <= this.queuedSeq) return;
    this.queuedSeq = event.seq;
    this.queue.push(event);
    void this.pump();
  }

  /**
   * Reset to a host snapshot after a reconnect: apply the full view and treat
   * `seq` as played, so only newer events are replayed. Queued events up to
   * `seq` are dropped; newer queued events are not part of the snapshot and
   * still play after it.
   */
  reset(view: BattleView, seq: number): void {
    const kept = this.queue.filter((e) => e.seq > seq);
    this.queue.length = 0;
    this.queue.push(...kept);
    this.apply(view);
    // The dedup guard must cover the kept events too: a kept event re-sent
    // after the reset (a catch-up re-sends past the peer's last ack) would
    // otherwise pass `event.seq <= queuedSeq` and play twice.
    this.queuedSeq = kept.reduce((max, e) => Math.max(max, e.seq), seq);
    this.playedSeq = seq;
    const done = this.waiters.filter((w) => w.seq <= seq);
    this.waiters = this.waiters.filter((w) => w.seq > seq);
    done.forEach((w) => w.resolve());
    void this.pump();
  }

  /** Resolves once every event up to `seq` has played. */
  played(seq: number): Promise<void> {
    if (seq <= this.playedSeq) return Promise.resolve();
    return new Promise((resolve) => this.waiters.push({ seq, resolve }));
  }

  private async pump(): Promise<void> {
    if (this.playing) return;
    this.playing = true;
    while (this.queue.length) {
      const event = this.queue.shift()!;
      await this.play(event);
      // A reset to a newer snapshot while this event played may already be
      // past its seq; the played mark never goes back behind it.
      if (event.seq > this.playedSeq) this.playedSeq = event.seq;
      const done = this.waiters.filter((w) => w.seq <= event.seq);
      this.waiters = this.waiters.filter((w) => w.seq > event.seq);
      done.forEach((w) => w.resolve());
    }
    this.playing = false;
  }

  private async play(event: BattleEvent): Promise<void> {
    if (event.patch) this.apply(event.patch);
    if (event.call) await this.call(event.call, event);
    if (this.state.phase() === 'result') this.endResolve?.();
  }

  /** Put a host patch into this device's state, seen from here, names in this device's language. */
  private apply(patch: ViewPatch): void {
    const local = this.view.view(patch);
    const rename = (team: BattlePokemon[]) => team.map((p) => ({ ...p, name: this.speciesName(p.dexId, p.name) }));
    if (local.playerTeam) local.playerTeam = rename(local.playerTeam);
    if (local.opponentTeam) local.opponentTeam = rename(local.opponentTeam);
    applyView(this.state, local);
  }

  private async call(c: PresenterCall, event: BattleEvent): Promise<void> {
    const p = this.presenter;
    const slot = (ref: SlotRef): Slot => this.view.ref(ref) ?? { side: 'player', pos: 0 };
    const move = (id: string): Move | undefined => this.moveFor(id);
    const swap = () => {
      // A reset to a newer snapshot while the animation ran made this swap
      // stale: the snapshot already carries the change it would apply.
      if (event.swap && event.seq > this.playedSeq) this.apply(event.swap);
    };
    switch (c.m) {
      case 'wait':
        return p.wait(c.ms);
      case 'moveSound': {
        const m = move(c.move);
        if (m) p.moveSound(m);
        return;
      }
      case 'hitSound':
        return p.hitSound(c.effectiveness);
      case 'cry':
        return p.cry(c.dexId, c.faint);
      case 'stopMusic':
        return p.stopMusic();
      case 'playMove': {
        const m = move(c.move);
        if (m) await p.playMove(m, slot(c.user), slot(c.target), c.phase);
        return;
      }
      case 'hitFlash': {
        const m = move(c.move);
        if (m) await p.hitFlash(slot(c.slot), m);
        return;
      }
      case 'dodge':
        return p.dodge(slot(c.slot));
      case 'blownAway':
        return p.blownAway(slot(c.slot));
      case 'protect': {
        const m = move(c.move);
        if (m) await p.protect(m, slot(c.user), slot(c.foe));
        return;
      }
      case 'guard': {
        const m = move(c.move);
        if (m) await p.guard(m, c.slots.map(slot));
        return;
      }
      case 'blocked':
        return p.blocked(slot(c.slot));
      case 'substitute':
        return p.substitute(slot(c.slot), swap);
      case 'substituteFade':
        return p.substituteFade(slot(c.slot), swap);
      case 'useItem':
        return p.useItem(c.item, c.slot ? slot(c.slot) : null);
      case 'hide':
        return p.hide(c.slots.map(slot));
      case 'prepareSendOut':
        return p.prepareSendOut(slot(c.slot));
      case 'sendOut':
        return p.sendOut(slot(c.slot));
      case 'recall':
        return p.recall(slot(c.slot));
      case 'faint':
        return p.faint(slot(c.slot));
    }
  }
}
