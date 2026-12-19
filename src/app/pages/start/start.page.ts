import { Component, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { IonContent, IonButton } from '@ionic/angular/standalone';
import { TranslatePipe } from '@ngx-translate/core';
import { frontSpritePath } from '../../core/models/pokemon.model';
import { TRAINER_AVATARS } from '../../core/models/trainer.model';
import { SessionService } from '../../core/multiplayer/session.service';
import { GameNameService } from '../../core/services/game-name.service';
import { SettingsService } from '../../core/services/settings.service';
import { TeamService } from '../../core/services/team.service';
import { TrainerImageDirective } from '../../shared/trainer-image/trainer-image.directive';

@Component({
  selector: 'app-start',
  standalone: true,
  imports: [TrainerImageDirective, IonContent, IonButton, TranslatePipe],
  templateUrl: './start.page.html',
  styleUrl: './start.page.scss',
})
export class StartPage {
  private readonly router = inject(Router);
  private readonly settings = inject(SettingsService);
  private readonly gn = inject(GameNameService);
  readonly teamService = inject(TeamService);

  /** Local multiplayer exists in the native apps, in dev builds (two tabs) and for web guests. */
  readonly multiplayerAvailable = SessionService.localAvailable();
  /** The online lobby: web builds with a configured server (separate from local multiplayer). */
  readonly onlineAvailable = SessionService.onlineAvailable();

  /** Which menu the hub shows: the main menu or one of its submenus. */
  readonly menu = signal<'main' | 'challenges' | 'misc'>('main');

  readonly spritePath = frontSpritePath;
  readonly slotIndexes = [0, 1, 2, 3, 4, 5];

  /** Species name of a team slot in the active UI language (stored name is German). */
  monName(mon: { speciesNum: number; name: string }): string {
    return this.gn.species(mon.speciesNum, mon.name);
  }

  readonly avatarId = computed(() => this.settings.trainerAvatar());
  readonly avatarLabel = computed(
    () => TRAINER_AVATARS.find((a) => a.id === this.settings.trainerAvatar())?.label ?? '',
  );

  openChallenges(): void {
    this.menu.set('challenges');
  }

  closeChallenges(): void {
    this.menu.set('main');
  }

  openMisc(): void {
    this.menu.set('misc');
  }

  closeMisc(): void {
    this.menu.set('main');
  }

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

  goToMastersEight(): void {
    this.router.navigateByUrl('/masters-eight');
  }

  goToCups(): void {
    this.router.navigateByUrl('/cups');
  }
  
  goToSimulator(): void {
    this.router.navigateByUrl('/simulator');
  }

  goToMinigames(): void {
    this.router.navigateByUrl('/minigames');
  }

  goToStats(): void {
    this.router.navigateByUrl('/stats');
  }

  goToTeams(): void {
    this.router.navigateByUrl('/teams');
  }

  goToDebugBattle(): void {
    this.router.navigateByUrl('/debug-battle');
  }

  goToReplays(): void {
    this.router.navigateByUrl('/replays');
  }

  goToMultiplayer(): void {
    this.router.navigateByUrl('/multiplayer');
  }

  goToOnline(): void {
    this.router.navigateByUrl('/multiplayer/online');
  }

  goToSettings(): void {
    this.router.navigateByUrl('/settings');
  }
}
