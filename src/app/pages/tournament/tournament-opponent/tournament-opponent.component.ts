import { Component, input } from '@angular/core';
import { frontSpritePath } from '../../../core/models/pokemon.model';
import type { TournamentEntrant } from '../../../core/models/tournament.model';
import { TrainerImageDirective } from '../../../shared/trainer-image/trainer-image.directive';

/** The next opponent on a tournament's next-match card: avatar, name and team sprites. */
@Component({
  selector: 'app-tournament-opponent',
  standalone: true,
  imports: [TrainerImageDirective],
  template: `
    <div class="opponent">
      <img class="opponent-avatar" [appTrainerImage]="entrant().trainerId" [alt]="entrant().name" />
      <strong>{{ entrant().name }}</strong>
    </div>
    <div class="mon-row">
      @for (mon of entrant().team; track $index) {
        <img [src]="spritePath(mon.speciesNum)" [alt]="mon.name" [title]="mon.name" />
      }
    </div>
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: 8px;
    }

    .opponent {
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 10px;
      font-size: 16px;
    }

    .opponent-avatar {
      width: 64px;
      height: 64px;
      object-fit: contain;
    }

    .mon-row {
      display: flex;
      flex-wrap: wrap;
      justify-content: center;
      gap: 4px;

      img {
        width: 48px;
        height: 48px;
        image-rendering: pixelated;
      }
    }
  `,
})
export class TournamentOpponentComponent {
  readonly entrant = input.required<TournamentEntrant>();
  readonly spritePath = frontSpritePath;
}
