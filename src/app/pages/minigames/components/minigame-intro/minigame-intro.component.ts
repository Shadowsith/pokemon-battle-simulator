import { Component, inject, input, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { frontSpritePath } from '../../../../core/models/pokemon.model';
import { MinigameDef } from '../../../../core/minigames/minigame-registry';
import { MINIGAME_DIFFICULTIES, MinigameDifficulty } from '../../../../core/minigames/minigame-types';
import { MinigameRecord } from '../../../../core/services/minigame-score.service';
import { GameNameService } from '../../../../core/services/game-name.service';

/** Intro screen of a minigame: rules, Pokémon pick, NPC difficulty, start. */
@Component({
  selector: 'app-minigame-intro',
  standalone: true,
  imports: [TranslatePipe],
  templateUrl: './minigame-intro.component.html',
  styleUrl: './minigame-intro.component.scss',
})
export class MinigameIntroComponent {
  private readonly gn = inject(GameNameService);

  readonly def = input.required<MinigameDef>();
  readonly species = input.required<number>();
  readonly difficulty = input.required<MinigameDifficulty>();
  readonly record = input<MinigameRecord | undefined>();

  readonly speciesChange = output<number>();
  readonly difficultyChange = output<MinigameDifficulty>();
  readonly start = output<void>();

  readonly difficulties = MINIGAME_DIFFICULTIES;
  readonly sprite = frontSpritePath;

  name(num: number): string {
    return this.gn.species(num);
  }
}
