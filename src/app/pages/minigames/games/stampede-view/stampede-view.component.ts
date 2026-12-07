import { Component, inject, input } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { frontSpritePath } from '../../../../core/models/pokemon.model';
import { StampedeMemberView, StampedeView } from '../../../../core/minigames/stampede/stampede-game';
import { GameNameService } from '../../../../core/services/game-name.service';
import { MinigameEffect } from '../../services/dom-minigame-sink';

/**
 * Zählparade screen: a parade of Pokémon marches along a band behind the
 * four lanes while every player taps their counter for the announced target
 * species. The players' sprites stay put; only the parade moves.
 */
@Component({
  selector: 'app-stampede-view',
  standalone: true,
  imports: [TranslatePipe],
  templateUrl: './stampede-view.component.html',
  styleUrl: './stampede-view.component.scss',
})
export class StampedeViewComponent {
  private readonly gn = inject(GameNameService);

  readonly view = input.required<StampedeView>();
  readonly effects = input<MinigameEffect[]>([]);

  readonly sprite = frontSpritePath;

  name(num: number): string {
    return this.gn.species(num);
  }

  /** Centre of a marcher in % of the band width. */
  leftPct(m: StampedeMemberView): number {
    return m.progress * 100;
  }

  effectsFor(slot: number): MinigameEffect[] {
    return this.effects().filter((e) => e.slot === slot);
  }
}
