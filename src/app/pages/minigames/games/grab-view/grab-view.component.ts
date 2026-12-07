import { Component, computed, inject, input } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { frontSpritePath } from '../../../../core/models/pokemon.model';
import { GrabView } from '../../../../core/minigames/grab/grab-game';
import { GameNameService } from '../../../../core/services/game-name.service';
import { MinigameEffect } from '../../services/dom-minigame-sink';

/**
 * Zugriff screen: a picnic with four covered dishes. A cover lifts at random
 * times, showing a berry (grab it: +1, the berry flies to the Pokémon) or a
 * Voltorb decoy (tap = −1 and stunned). The Pokémon sprites stay put.
 */
@Component({
  selector: 'app-grab-view',
  standalone: true,
  imports: [TranslatePipe],
  templateUrl: './grab-view.component.html',
  styleUrl: './grab-view.component.scss',
})
export class GrabViewComponent {
  private readonly gn = inject(GameNameService);

  readonly view = input.required<GrabView>();
  readonly effects = input<MinigameEffect[]>([]);

  readonly sprite = frontSpritePath;

  readonly lanes = computed(() => {
    const v = this.view();
    return v.seats.map((seat) => ({
      seat,
      reveals: v.reveals.filter((r) => r.lane === seat.slot),
    }));
  });

  name(num: number): string {
    return this.gn.species(num);
  }

  effectsFor(slot: number): MinigameEffect[] {
    return this.effects().filter((e) => e.slot === slot);
  }

  effectText(e: MinigameEffect): string {
    switch (e.kind) {
      case 'grab':
        return `+${e.value ?? 1}`;
      case 'zap':
        return `${e.value ?? -1}`;
      default:
        return '';
    }
  }
}
