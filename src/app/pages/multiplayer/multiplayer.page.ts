import { Component, OnInit, effect, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { IonButton, IonContent, IonSelect, IonSelectOption } from '@ionic/angular/standalone';
import { TranslatePipe } from '@ngx-translate/core';
import { BattleFormat } from '../../core/battle/battle-format';
import { frontSpritePath } from '../../core/models/pokemon.model';
import { LanguageService } from '../../core/services/language.service';
import { ItemIconComponent } from '../../shared/item-icon/item-icon.component';
import { SessionService } from '../../core/multiplayer/session.service';
import { SessionInfo } from '../../core/multiplayer/transport';
import { TrainerImageService } from '../../core/services/trainer-image.service';

/**
 * Multiplayer entry page (docs/multiplayer-concept.md, section "UI"):
 * host / join over the local network, then the lobby with seats, team
 * previews and ready states. Once the host starts, both devices move on to
 * the battle page, which takes the battle from the session.
 */
@Component({
  selector: 'app-multiplayer',
  standalone: true,
  imports: [IonContent, IonButton, IonSelect, IonSelectOption, ItemIconComponent, TranslatePipe],
  templateUrl: './multiplayer.page.html',
  styleUrl: './multiplayer.page.scss',
})
export class MultiplayerPage implements OnInit {
  private readonly router = inject(Router);
  private readonly lang = inject(LanguageService);
  readonly session = inject(SessionService);

  readonly spritePath = frontSpritePath;
  private readonly trainerImages = inject(TrainerImageService);
  readonly avatarPath = (id: string): string => this.trainerImages.path(id);
  readonly format = signal<BattleFormat>('singles');
  /** Host lobby option: turn timer of 60 s per decision (off by default). */
  readonly turnTimer = signal(false);
  readonly busy = signal(false);

  constructor() {
    effect(() => {
      if (this.session.phase() === 'battle' && this.session.hasPendingBattle()) {
        void this.router.navigateByUrl('/battle');
      }
    });
  }

  ngOnInit(): void {
    if (this.session.phase() === 'idle') this.session.startDiscovery();
  }

  async host(): Promise<void> {
    this.busy.set(true);
    try {
      await this.session.host(this.format(), this.turnTimer() ? 60 : undefined);
    } catch (e) {
      this.session.setError(e instanceof Error ? e.message : String(e));
    } finally {
      this.busy.set(false);
    }
  }

  async join(info: SessionInfo): Promise<void> {
    this.busy.set(true);
    try {
      await this.session.join(info);
    } finally {
      this.busy.set(false);
    }
  }

  setFormat(ev: Event): void {
    const value = (ev as CustomEvent<{ value: BattleFormat }>).detail.value;
    if (value === 'singles' || value === 'doubles') this.format.set(value);
  }

  toggleReady(): void {
    this.session.setReady(!this.session.myReady());
  }

  start(): void {
    this.session.start();
  }

  async leave(): Promise<void> {
    await this.session.leave();
    this.router.navigateByUrl('/team-select');
  }

  formatLabel(f: BattleFormat): string {
    return this.lang.t(f === 'singles' ? 'format.singlesShort' : 'format.doublesShort');
  }
}
