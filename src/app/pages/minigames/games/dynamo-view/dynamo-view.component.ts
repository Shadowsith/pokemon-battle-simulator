import { Component, computed, inject, input } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { frontSpritePath } from '../../../../core/models/pokemon.model';
import { DynamoView } from '../../../../core/minigames/dynamo/dynamo-game';
import { GameNameService } from '../../../../core/services/game-name.service';
import { MinigameEffect } from '../../services/dom-minigame-sink';

/**
 * Dynamo screen: four generators in a power plant. Each lane shows a lamp
 * tower lit by the charge, the Pokémon on its generator (still; it glows
 * brighter and sparks faster the higher the charge), the charge bar and the
 * energy collected.
 */
@Component({
  selector: 'app-dynamo-view',
  standalone: true,
  imports: [TranslatePipe],
  templateUrl: './dynamo-view.component.html',
  styleUrl: './dynamo-view.component.scss',
})
export class DynamoViewComponent {
  private readonly gn = inject(GameNameService);

  readonly view = input.required<DynamoView>();
  readonly effects = input<MinigameEffect[]>([]);

  readonly sprite = frontSpritePath;

  /** Lamp indexes from top to bottom. */
  readonly lampRows = computed(() => Array.from({ length: this.view().lamps }, (_, i) => this.view().lamps - i));

  readonly lanes = computed(() => {
    const v = this.view();
    return v.seats.map((seat) => ({ seat, pct: (seat.charge / v.maxCharge) * 100, glow: seat.charge / v.maxCharge }));
  });

  name(num: number): string {
    return this.gn.species(num);
  }

  topFlash(slot: number): boolean {
    return this.effects().some((e) => e.slot === slot && e.kind === 'topLamp');
  }
}
