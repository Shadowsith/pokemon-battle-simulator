import { Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonButton, IonContent, IonIcon } from '@ionic/angular/standalone';
import { TranslatePipe } from '@ngx-translate/core';
import '../../shared/icons';
import { frontSpritePath } from '../../core/models/pokemon.model';
import { MINIGAMES } from '../../core/minigames/minigame-registry';
import { MinigameScoreService } from '../../core/services/minigame-score.service';

/** The minigame corner: one card per game with its best score. */
@Component({
  selector: 'app-minigames',
  standalone: true,
  imports: [IonContent, IonButton, IonIcon, RouterLink, TranslatePipe],
  templateUrl: './minigames.page.html',
  styleUrl: './minigames.page.scss',
})
export class MinigamesPage {
  readonly scores = inject(MinigameScoreService);
  readonly games = MINIGAMES;
  readonly sprite = frontSpritePath;
}
