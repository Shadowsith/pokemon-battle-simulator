import { Component, computed, inject, input } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { frontSpritePath } from '../../../../core/models/pokemon.model';
import { CutView } from '../../../../core/minigames/cut/cut-game';
import { GameNameService } from '../../../../core/services/game-name.service';
import { MinigameEffect } from '../../services/dom-minigame-sink';

/** Log width in % of the lane; its mark sits in the middle of the log. */
const LOG_W = 55;

/**
 * Kerbenschnitt screen: a forest clearing with four lanes. A log with a notch
 * mark slides across each lane over a dashed cut line; the Pokémon stays put
 * at the bottom and the cut itself is a claw-slash effect at the line.
 */
@Component({
  selector: 'app-cut-view',
  standalone: true,
  imports: [TranslatePipe],
  templateUrl: './cut-view.component.html',
  styleUrl: './cut-view.component.scss',
})
export class CutViewComponent {
  private readonly gn = inject(GameNameService);

  readonly view = input.required<CutView>();
  readonly effects = input<MinigameEffect[]>([]);

  readonly sprite = frontSpritePath;

  readonly lanes = computed(() => {
    const v = this.view();
    return v.seats.map((seat) => ({
      seat,
      logs: v.logs
        .filter((l) => l.lane === seat.slot)
        .map((l) => ({
          log: l,
          /** Lane position of the mark in % (0 = left edge, 100 = right edge). */
          markPct: l.fromLeft ? l.progress * 100 : 100 - l.progress * 100,
          /** Left edge of the log so the mark sits at markPct. */
          leftPct: (l.fromLeft ? l.progress * 100 : 100 - l.progress * 100) - LOG_W / 2,
        })),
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
      case 'perfect':
        return `+${e.value ?? 2}`;
      case 'cut':
        return `+${e.value ?? 1}`;
      default:
        return '';
    }
  }

  isSlash(e: MinigameEffect): boolean {
    return e.kind === 'cut' || e.kind === 'perfect';
  }

  logWidth(): string {
    return `${LOG_W}%`;
  }

  lineLeft(): string {
    return `${this.view().linePct}%`;
  }
}
