import { signal } from '@angular/core';
import { MinigameSink } from '../../../core/minigames/minigame-sink';
import { MinigameEvent } from '../../../core/minigames/minigame-types';
import { AudioService } from '../../../core/services/audio.service';

/** A short-lived visual effect on one lane (floating text, flash). */
export interface MinigameEffect {
  id: number;
  slot: number;
  kind: string;
  value?: number;
}

/** How long an effect stays in the list (its CSS animation is a bit shorter). */
const EFFECT_MS = 800;

/** Sounds per event kind; only events of the player's own lane (or global ones) make a sound. */
const SFX: Record<string, string> = {
  rockSpawn: 'rock_fall',
  block: 'block',
  perfect: 'perfect',
  hit: 'hit',
  exhausted: 'exhausted',
  lampUp: 'lamp',
  topLamp: 'top_lamp',
  snore: 'snore',
  sleep: 'sleep',
  selfSleep: 'sleep',
  wake: 'wake',
  logSpawn: 'slide',
  cut: 'slash',
  good: 'lamp',
  complete: 'perfect',
  wrong: 'hit',
  roundStart: 'count',
  lift: 'lift',
  grab: 'grab',
  zap: 'zap',
  tap: 'lamp',
  reveal: 'perfect',
  paradeSpawn: 'march',
  end: 'whistle',
};

/**
 * The page's sink: turns a step's events into minigame sounds and short CSS
 * effects. Effects are kept for every lane; sounds only for the viewer's lane,
 * so four lanes never drown each other out.
 */
export class DomMinigameSink implements MinigameSink {
  private nextId = 1;
  private readonly _effects = signal<MinigameEffect[]>([]);
  readonly effects = this._effects.asReadonly();
  private readonly timers = new Set<ReturnType<typeof setTimeout>>();

  constructor(
    private readonly audio: AudioService,
    private readonly viewer: number,
  ) {}

  handle(events: MinigameEvent[]): void {
    for (const e of events) {
      const own = e.slot === undefined || e.slot === this.viewer;
      const sfx = e.kind === 'cue' ? `cue${e.value ?? 0}` : SFX[e.kind];
      if (sfx && own) this.audio.playMinigameSfx(sfx);
      if (e.slot !== undefined && e.kind !== 'rockSpawn') this.addEffect(e);
    }
  }

  private addEffect(e: MinigameEvent): void {
    const fx: MinigameEffect = { id: this.nextId++, slot: e.slot!, kind: e.kind, value: e.value };
    this._effects.update((list) => [...list, fx]);
    const t = setTimeout(() => {
      this.timers.delete(t);
      this._effects.update((list) => list.filter((x) => x.id !== fx.id));
    }, EFFECT_MS);
    this.timers.add(t);
  }

  dispose(): void {
    for (const t of this.timers) clearTimeout(t);
    this.timers.clear();
    this._effects.set([]);
  }
}
