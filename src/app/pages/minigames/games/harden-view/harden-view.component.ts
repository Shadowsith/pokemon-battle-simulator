import { Component, computed, inject, input } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { frontSpritePath } from '../../../../core/models/pokemon.model';
import { HardenRockView, HardenView } from '../../../../core/minigames/harden/harden-game';
import { GameNameService } from '../../../../core/services/game-name.service';
import { MinigameEffect } from '../../services/dom-minigame-sink';

/** Share of the warning time in which the rock itself is visible (it falls in the last part). */
const FALL_FROM = 0.5;

/**
 * Steinschlag screen: four lanes on a rocky slope. Each lane shows its
 * Pokémon (still; hard = metallic tint and a slight squash), the growing
 * shadow and the falling rock, the Härte-Leiste and the score.
 */
@Component({
  selector: 'app-harden-view',
  standalone: true,
  imports: [TranslatePipe],
  templateUrl: './harden-view.component.html',
  styleUrl: './harden-view.component.scss',
})
export class HardenViewComponent {
  private readonly gn = inject(GameNameService);

  readonly view = input.required<HardenView>();
  readonly effects = input<MinigameEffect[]>([]);

  readonly sprite = frontSpritePath;

  readonly lanes = computed(() => {
    const v = this.view();
    return v.seats.map((seat) => ({
      seat,
      rocks: v.rocks.filter((r) => r.lane === seat.slot),
      gaugePct: (seat.gauge / v.maxGauge) * 100,
    }));
  });

  name(num: number): string {
    return this.gn.species(num);
  }

  effectsFor(slot: number): MinigameEffect[] {
    return this.effects().filter((e) => e.slot === slot);
  }

  /** Shadow size grows from a dot to full size as the rock approaches. */
  shadowScale(r: HardenRockView): number {
    return 0.2 + 0.8 * r.progress;
  }

  /** Rock fall: hidden at first, then accelerating down onto the Pokémon (0 = top, 1 = landed). */
  rockVisible(r: HardenRockView): boolean {
    return r.progress >= FALL_FROM;
  }

  rockDrop(r: HardenRockView): number {
    const u = Math.max(0, (r.progress - FALL_FROM) / (1 - FALL_FROM));
    return u * u;
  }

  effectText(e: MinigameEffect): string {
    switch (e.kind) {
      case 'block':
        return '+1';
      case 'perfect':
        return '+2';
      case 'hit':
        return '−1';
      default:
        return '';
    }
  }
}
