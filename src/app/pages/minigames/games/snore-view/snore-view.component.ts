import { Component, computed, inject, input } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { frontSpritePath } from '../../../../core/models/pokemon.model';
import { SnoreView } from '../../../../core/minigames/snore/snore-game';
import { GameNameService } from '../../../../core/services/game-name.service';
import { MinigameEffect } from '../../services/dom-minigame-sink';

/**
 * Hypnose-Pendel screen: a starry night over four lanes with one pendulum
 * swinging above them. Tap when the bob is inside the glowing centre zone to
 * snore the others asleep; outside the zone you fall asleep yourself. Sleeping
 * Pokémon get a blue tint and floating "Zzz", plus a bar of the mashes still
 * needed to wake.
 */
@Component({
  selector: 'app-snore-view',
  standalone: true,
  imports: [TranslatePipe],
  templateUrl: './snore-view.component.html',
  styleUrl: './snore-view.component.scss',
})
export class SnoreViewComponent {
  private readonly gn = inject(GameNameService);

  readonly view = input.required<SnoreView>();
  readonly effects = input<MinigameEffect[]>([]);

  readonly sprite = frontSpritePath;

  /** Arm length so the bob travels across 86 % of the stage width. */
  readonly armLen = computed(() => {
    const max = (this.view().pendulum.maxAngleDeg * Math.PI) / 180;
    return `${(86 / (2 * Math.sin(max))).toFixed(2)}cqw`;
  });

  /** Width of the centre tap zone, relative to the bob's travel. */
  readonly zoneWidth = computed(() => {
    const p = this.view().pendulum;
    const w = (p.windowDeg * Math.PI) / 180;
    const m = (p.maxAngleDeg * Math.PI) / 180;
    return `${(86 * (Math.sin(w) / Math.sin(m))).toFixed(2)}cqw`;
  });

  readonly lanes = computed(() =>
    this.view().seats.map((seat) => ({
      seat,
      wakePct: ((seat.wakeTapsTotal - seat.wakeTapsLeft) / seat.wakeTapsTotal) * 100,
    })),
  );

  name(num: number): string {
    return this.gn.species(num);
  }

  effectsFor(slot: number): MinigameEffect[] {
    return this.effects().filter((e) => e.slot === slot);
  }

  effectText(e: MinigameEffect): string {
    switch (e.kind) {
      case 'snore':
        return `+${e.value ?? 1}`;
      case 'sleep':
      case 'selfSleep':
        return 'Zzz';
      default:
        return '';
    }
  }
}
