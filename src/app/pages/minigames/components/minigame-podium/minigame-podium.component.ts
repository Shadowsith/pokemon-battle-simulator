import { Component, computed, inject, input } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { frontSpritePath } from '../../../../core/models/pokemon.model';
import { MinigameResult } from '../../../../core/minigames/minigame-types';
import { GameNameService } from '../../../../core/services/game-name.service';

/** Final ranking: podium for places 1-3 (2 - 1 - 3 order), the rest listed below. */
@Component({
  selector: 'app-minigame-podium',
  standalone: true,
  imports: [TranslatePipe],
  templateUrl: './minigame-podium.component.html',
  styleUrl: './minigame-podium.component.scss',
})
export class MinigamePodiumComponent {
  private readonly gn = inject(GameNameService);

  readonly results = input.required<MinigameResult[]>();
  readonly playerSlot = input(0);
  readonly scoreKey = input.required<string>();
  readonly newRecord = input(false);

  readonly sprite = frontSpritePath;

  /** Top three in podium order: second, first, third. */
  readonly podium = computed(() => {
    const top = this.results().slice(0, 3);
    return [top[1], top[0], top[2]].filter((r): r is MinigameResult => !!r);
  });
  readonly rest = computed(() => this.results().slice(3));
  readonly player = computed(() => this.results().find((r) => r.slot === this.playerSlot()));

  name(num: number): string {
    return this.gn.species(num);
  }
}
