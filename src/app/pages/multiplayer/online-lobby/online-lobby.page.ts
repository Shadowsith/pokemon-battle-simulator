import {
  Component,
  DestroyRef,
  OnInit,
  computed,
  effect,
  inject,
  signal,
} from '@angular/core';
import { Router } from '@angular/router';
import { IonButton, IonContent, IonInput } from '@ionic/angular/standalone';
import { TranslatePipe } from '@ngx-translate/core';
import { TRAINER_AVATARS } from '../../../core/models/trainer.model';
import type { LobbyRoom } from '../../../core/multiplayer/protocol-online';
import { SessionService } from '../../../core/multiplayer/session.service';
import { SettingsService } from '../../../core/services/settings.service';
import { TrainerImageDirective } from '../../../shared/trainer-image/trainer-image.directive';
import {
  ONLINE_SESSION,
  type OnlineSessionApi,
} from './online-session.api';
import { LobbyPlayerListComponent } from './lobby-player-list.component';
import { LobbyRoomListComponent } from './lobby-room-list.component';
import {
  CreateRoomDialogComponent,
  type CreateRoomRequest,
} from './create-room-dialog.component';
import {
  JoinCodeDialogComponent,
  type JoinCodeRequest,
} from './join-code-dialog.component';
import {
  RandomBattleDialogComponent,
  type QueueRequest,
} from './random-battle-dialog.component';
import { SearchBannerComponent } from './search-banner.component';

type LobbyDialog = 'create' | 'code' | 'queue' | null;

/**
 * Online lobby page (docs/multiplayer-server-concept.md §E/§F): players
 * online with status and search circles, open and running rooms in two tabs,
 * "Raum erstellen" / "Mit Code beitreten" / "Zufallskampf" and the search
 * banner with the 3-minute prompt. The lobby state comes from
 * `OnlineSessionService` (W3-B) through the ONLINE_SESSION token; once a room
 * or match hands over to the session, the battle page opens as in the local
 * multiplayer flow.
 */
@Component({
  selector: 'app-online-lobby',
  standalone: true,
  imports: [
    IonContent,
    IonButton,
    IonInput,
    TranslatePipe,
    TrainerImageDirective,
    LobbyPlayerListComponent,
    LobbyRoomListComponent,
    CreateRoomDialogComponent,
    JoinCodeDialogComponent,
    RandomBattleDialogComponent,
    SearchBannerComponent,
  ],
  templateUrl: './online-lobby.page.html',
  styleUrl: './online-lobby.page.scss',
})
export class OnlineLobbyPage implements OnInit {
  private readonly router = inject(Router);
  private readonly session = inject(SessionService);
  private readonly settings = inject(SettingsService);
  private readonly destroyRef = inject(DestroyRef);
  readonly online = inject(ONLINE_SESSION);

  readonly avatars = TRAINER_AVATARS;

  /** Ticking clock for the elapsed labels (the server sends no per-second deltas). */
  readonly now = signal(Date.now());
  /** Doc §E: two columns, on narrow phones two tabs "Spieler" / "Räume". */
  readonly narrow = signal(false);
  readonly mobileTab = signal<'players' | 'rooms'>('players');

  /** Which dialog sheet is open; the join sheet may carry a room's code. */
  readonly dialog = signal<LobbyDialog>(null);
  readonly joinPresetCode = signal<string | null>(null);

  readonly busy = signal(false);
  /** The code of the room this player created (shown until the battle starts). */
  readonly roomCode = signal<string | null>(null);

  /** Profile editing (nickname + sprite, sent with setProfile). */
  readonly profileEditing = signal(false);
  readonly profileName = signal('');
  readonly profileAvatar = signal(this.settings.trainerAvatar());
  readonly profileNameValid = computed(() => this.profileName().trim().length >= 3);

  /** The own entry of the player list (names are unique among players online). */
  readonly selfName = computed(() => this.online.profile()?.name ?? null);

  constructor() {
    // A joined room or found match starts the battle through the session.
    effect(() => {
      if (this.session.phase() === 'battle' && this.session.hasPendingBattle()) {
        void this.router.navigateByUrl('/battle');
      }
    });

    const timer = setInterval(() => this.now.set(Date.now()), 1000);
    const media = window.matchMedia('(max-width: 599.9px)');
    this.narrow.set(media.matches);
    const onMedia = (ev: MediaQueryListEvent) => this.narrow.set(ev.matches);
    media.addEventListener('change', onMedia);
    this.destroyRef.onDestroy(() => {
      clearInterval(timer);
      media.removeEventListener('change', onMedia);
    });
  }

  ngOnInit(): void {
    const profile = this.online.profile();
    if (profile) {
      this.profileName.set(profile.name);
      this.profileAvatar.set(profile.avatarId);
    }
    if (this.online.status() === 'offline') {
      // Errors surface through lastError; the page stays usable offline.
      this.online.connect().catch(() => undefined);
    }
  }

  openDialog(kind: Exclude<LobbyDialog, null>): void {
    this.joinPresetCode.set(null);
    this.dialog.set(kind);
  }

  /** "Beitreten" on an open room: the join sheet with the code prefilled. */
  joinRoom(room: LobbyRoom): void {
    this.joinPresetCode.set(room.code);
    this.dialog.set('code');
  }

  closeDialog(): void {
    this.dialog.set(null);
    this.joinPresetCode.set(null);
  }

  async onCreated(request: CreateRoomRequest): Promise<void> {
    this.busy.set(true);
    try {
      const code = await this.online.createRoom(
        { mode: request.mode, format: request.format, visibility: request.visibility },
        request.team.pokemon
      );
      this.roomCode.set(code);
      this.closeDialog();
    } catch {
      // lastError carries the reason; the sheet stays open.
    } finally {
      this.busy.set(false);
    }
  }

  async onJoined(request: JoinCodeRequest): Promise<void> {
    this.busy.set(true);
    try {
      await this.online.joinRoom(request.code, request.team.pokemon);
      this.closeDialog();
    } catch {
      // lastError carries the reason; the sheet stays open.
    } finally {
      this.busy.set(false);
    }
  }

  onQueued(request: QueueRequest): void {
    this.online.joinQueue(request.mode, request.format, request.team.pokemon);
    this.closeDialog();
  }

  cancelQueue(): void {
    this.online.leaveQueue();
  }

  keepSearching(): void {
    this.online.keepSearching();
  }

  onNameInput(ev: Event): void {
    this.profileName.set((ev as CustomEvent<{ value?: string }>).detail.value ?? '');
  }

  saveProfile(): void {
    const name = this.profileName().trim();
    if (name.length < 3) return;
    this.online.setProfile(name, this.profileAvatar());
    this.profileEditing.set(false);
  }

  /** Back to the main menu: the online lobby is its own entry there, not part of local multiplayer. */
  back(): void {
    void this.router.navigateByUrl('/start');
  }
}
