import { Component, computed, inject, input, output } from '@angular/core';
import { IonButton } from '@ionic/angular/standalone';
import { TranslatePipe } from '@ngx-translate/core';
import type { CupRun, CupStage } from '../../../core/cups/cup-run';
import { frontSpritePath } from '../../../core/models/pokemon.model';
import { GameNameService } from '../../../core/services/game-name.service';
import { TrainerImageDirective } from '../../../shared/trainer-image/trainer-image.directive';

type StageState = 'beaten' | 'next' | 'lost' | 'upcoming';

/** A running cup: the stage track, the next opponent with its team, and the end screens. */
@Component({
  selector: 'app-cup-run-view',
  standalone: true,
  imports: [TrainerImageDirective, IonButton, TranslatePipe],
  templateUrl: './cup-run-view.component.html',
  styleUrl: './cup-run-view.component.scss',
})
export class CupRunViewComponent {
  private readonly gn = inject(GameNameService);

  readonly run = input.required<CupRun>();
  /** i18n key of the cup's name. */
  readonly nameKey = input.required<string>();
  readonly startFight = output<void>();
  readonly forfeit = output<void>();
  readonly again = output<void>();
  readonly otherCup = output<void>();
  readonly toMenu = output<void>();

  readonly spritePath = frontSpritePath;

  readonly rows = computed<{ stage: CupStage; state: StageState }[]>(() => {
    const r = this.run();
    return r.stages.map((stage, i) => {
      let state: StageState;
      if (r.status === 'won') state = 'beaten';
      else if (r.status === 'lost')
        state = i < r.index ? 'beaten' : i === r.index ? 'lost' : 'upcoming';
      else state = i < r.index ? 'beaten' : i === r.index ? 'next' : 'upcoming';
      return { stage, state };
    });
  });

  readonly next = computed(() => {
    const r = this.run();
    return r.status === 'active' ? r.stages[r.index] : null;
  });

  monName(mon: { speciesNum: number; name: string }): string {
    return this.gn.species(mon.speciesNum, mon.name);
  }
}
