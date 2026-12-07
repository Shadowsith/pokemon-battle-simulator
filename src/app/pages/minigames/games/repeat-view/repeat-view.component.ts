import { Component, computed, inject, input } from '@angular/core';
import { IonIcon } from '@ionic/angular/standalone';
import { TranslatePipe } from '@ngx-translate/core';
import { frontSpritePath } from '../../../../core/models/pokemon.model';
import { RepeatView } from '../../../../core/minigames/repeat/repeat-game';
import { GameNameService } from '../../../../core/services/game-name.service';
import { MinigameEffect } from '../../services/dom-minigame-sink';

/** Icon per symbol index (0..3 = up/right/down/left). */
const SYMBOL_ICONS = ['arrow-up', 'arrow-forward', 'arrow-down', 'arrow-back'];

/**
 * Nachmacher screen: the sequence flashes as a row of arrows on top, then each
 * lane repeats it on its own display pad (matched prefix lit). A wrong tap or a
 * timeout greys the Pokémon out for the next round.
 */
@Component({
  selector: 'app-repeat-view',
  standalone: true,
  imports: [IonIcon, TranslatePipe],
  templateUrl: './repeat-view.component.html',
  styleUrl: './repeat-view.component.scss',
})
export class RepeatViewComponent {
  private readonly gn = inject(GameNameService);

  readonly view = input.required<RepeatView>();
  readonly effects = input<MinigameEffect[]>([]);

  readonly sprite = frontSpritePath;
  readonly symbolIcons = SYMBOL_ICONS;

  readonly chips = computed(() => this.view().seq.map((sym, i) => ({ sym, i })));

  readonly lanes = computed(() =>
    this.view().seats.map((seat) => ({
      seat,
      pad: this.view().seq.map((sym, i) => ({ sym, done: i < seat.cursor })),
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
      case 'good':
        return `+${e.value ?? 1}`;
      case 'complete':
        return `+${e.value ?? 2}`;
      default:
        return '';
    }
  }

  isWrong(e: MinigameEffect): boolean {
    return e.kind === 'wrong';
  }
}
