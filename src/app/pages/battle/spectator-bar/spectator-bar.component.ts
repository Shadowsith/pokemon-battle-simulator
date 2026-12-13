import { Component, inject, input, output } from '@angular/core';
import { Router } from '@angular/router';
import { IonButton } from '@ionic/angular/standalone';
import { TranslatePipe } from '@ngx-translate/core';
import { SessionService } from '../../../core/multiplayer/session.service';

/**
 * The spectator's controls under the field, shown instead of the move menu:
 * who is being watched, the side switch and leaving the session.
 */
@Component({
  selector: 'app-spectator-bar',
  standalone: true,
  imports: [IonButton, TranslatePipe],
  template: `
    <div class="spectator-bar">
      <span class="spectator-label">{{
        'battle.spectator.label' | translate: { watched: watched(), other: other() }
      }}</span>
      <div class="spectator-actions">
        <ion-button size="small" data-pad-autofocus [disabled]="!canSwitch()" (click)="switchSide.emit()">
          {{ 'battle.spectator.switchSide' | translate }}
        </ion-button>
        <ion-button size="small" fill="outline" data-pad-back (click)="leave()">
          {{ 'battle.spectator.leave' | translate }}
        </ion-button>
      </div>
    </div>
  `,
  styleUrl: './spectator-bar.component.scss',
})
export class SpectatorBarComponent {
  private readonly router = inject(Router);
  private readonly session = inject(SessionService);

  /** The watched trainer's name. */
  readonly watched = input.required<string>();
  /** The trainer facing the watched side. */
  readonly other = input.required<string>();
  /** False in coop: there is no seat on the NPC side to switch to. */
  readonly canSwitch = input.required<boolean>();
  /** Ask the flow to watch the other side. */
  readonly switchSide = output<void>();

  /** Leave the session and go back to the start screen. */
  leave(): void {
    void this.router.navigateByUrl('/start');
    void this.session.leave();
  }
}
