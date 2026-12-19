import { Component, inject, input, output } from '@angular/core';
import { Router } from '@angular/router';
import { IonButton } from '@ionic/angular/standalone';
import { TranslatePipe } from '@ngx-translate/core';

/**
 * The replay playback's controls under the field, shown instead of the move
 * menu: play / pause, the speed, the round jumps and the round slider, plus
 * leaving back to the replay list. The playback itself lives in the
 * `ReplayFlow`.
 */
@Component({
  selector: 'app-replay-bar',
  standalone: true,
  imports: [IonButton, TranslatePipe],
  template: `
    <div class="replay-bar">
      <span class="replay-badge">{{ 'replay.badge' | translate }}</span>
      <ion-button size="small" data-pad-autofocus (click)="toggle.emit()">
        {{ (playing() ? 'replay.controls.pause' : 'replay.controls.play') | translate }}
      </ion-button>
      <ion-button size="small" (click)="cycleSpeed.emit()">
        {{ 'replay.controls.speed' | translate: { speed: speed() } }}
      </ion-button>
      <span class="replay-round">{{
        'replay.controls.round' | translate: { n: round(), total: rounds() }
      }}</span>
      <input
        class="replay-slider"
        type="range"
        min="0"
        [max]="rounds()"
        [value]="round()"
        [attr.aria-label]="'replay.controls.round' | translate: { n: round(), total: rounds() }"
        (input)="jumpTo.emit(+$any($event.target).valueAsNumber)"
      />
      <ion-button size="small" fill="outline" [disabled]="round() <= 0" (click)="prevRound.emit()">
        {{ 'replay.controls.prevRound' | translate }}
      </ion-button>
      <ion-button
        size="small"
        fill="outline"
        [disabled]="round() >= rounds()"
        (click)="nextRound.emit()"
      >
        {{ 'replay.controls.nextRound' | translate }}
      </ion-button>
      <ion-button size="small" fill="clear" color="medium" data-pad-back (click)="leave()">
        {{ 'battle.result.toReplays' | translate }}
      </ion-button>
    </div>
  `,
  styleUrl: './replay-bar.component.scss',
})
export class ReplayBarComponent {
  private readonly router = inject(Router);

  /** True while the playback runs (the button shows "Pause" then). */
  readonly playing = input.required<boolean>();
  /** The playback speed (1x / 2x / 4x). */
  readonly speed = input.required<number>();
  /** The round the playback stands on (0 = before the first round). */
  readonly round = input.required<number>();
  /** The recording's highest round. */
  readonly rounds = input.required<number>();

  readonly toggle = output<void>();
  readonly cycleSpeed = output<void>();
  readonly prevRound = output<void>();
  readonly nextRound = output<void>();
  readonly jumpTo = output<number>();

  /** Leave the playback and go back to the replay list. */
  leave(): void {
    void this.router.navigateByUrl('/replays');
  }
}
