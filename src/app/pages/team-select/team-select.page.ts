import { Component, computed, inject } from '@angular/core';
import { Router } from '@angular/router';
import { IonContent, IonButton } from '@ionic/angular/standalone';
import { TranslatePipe } from '@ngx-translate/core';
import { frontSpritePath } from '../../core/models/pokemon.model';
import { TRAINER_AVATARS } from '../../core/models/trainer.model';
import { SessionService } from '../../core/multiplayer/session.service';
import { GameNameService } from '../../core/services/game-name.service';
import { SettingsService } from '../../core/services/settings.service';
import { TeamService } from '../../core/services/team.service';
import { TrainerImageService } from '../../core/services/trainer-image.service';

@Component({
  selector: 'app-team-select',
  standalone: true,
  imports: [IonContent, IonButton, TranslatePipe],
  templateUrl: './team-select.page.html',
  styleUrl: './team-select.page.scss',
})
export class TeamSelectPage {
  private readonly router = inject(Router);
  private readonly settings = inject(SettingsService);
  private readonly trainerImages = inject(TrainerImageService);
  private readonly gn = inject(GameNameService);
  readonly teamService = inject(TeamService);

  /** Local multiplayer exists in the native apps and in dev builds (two tabs). */
  readonly multiplayerAvailable = SessionService.available();

  readonly spritePath = frontSpritePath;
  readonly slotIndexes = [0, 1, 2, 3, 4, 5];

  /** Species name of a team slot in the active UI language (stored name is German). */
  monName(mon: { speciesNum: number; name: string }): string {
    return this.gn.species(mon.speciesNum, mon.name);
  }

  readonly avatarPath = computed(() => this.trainerImages.path(this.settings.trainerAvatar()));
  readonly avatarLabel = computed(
    () => TRAINER_AVATARS.find((a) => a.id === this.settings.trainerAvatar())?.label ?? '',
  );

  startBattle(): void {
    this.router.navigateByUrl('/battle');
  }

  goToCustomBattle(): void {
    this.router.navigateByUrl('/custom-battle');
  }

  goToTournament(): void {
    this.router.navigateByUrl('/tournament');
  }

  goToGyms(): void {
    this.router.navigateByUrl('/gym-challenge');
  }

  goToEliteFour(): void {
    this.router.navigateByUrl('/elite-four');
  }

  goToTeams(): void {
    this.router.navigateByUrl('/teams');
  }

  goToDebugBattle(): void {
    this.router.navigateByUrl('/debug-battle');
  }

  goToMultiplayer(): void {
    this.router.navigateByUrl('/multiplayer');
  }

  goToSettings(): void {
    this.router.navigateByUrl('/settings');
  }
}
