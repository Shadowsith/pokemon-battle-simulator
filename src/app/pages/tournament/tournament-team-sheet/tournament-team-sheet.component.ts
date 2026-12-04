import { Component, input, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { frontSpritePath } from '../../../core/models/pokemon.model';
import type { TournamentEntrant } from '../../../core/models/tournament.model';
import { TrainerImageDirective } from '../../../shared/trainer-image/trainer-image.directive';

/** Bottom sheet with one tournament entrant's team (opened by tapping them in the bracket). */
@Component({
  selector: 'app-tournament-team-sheet',
  standalone: true,
  imports: [TrainerImageDirective, TranslatePipe],
  templateUrl: './tournament-team-sheet.component.html',
  styleUrl: './tournament-team-sheet.component.scss',
})
export class TournamentTeamSheetComponent {
  readonly entrant = input.required<TournamentEntrant>();
  readonly closed = output<void>();
  readonly spritePath = frontSpritePath;
}
