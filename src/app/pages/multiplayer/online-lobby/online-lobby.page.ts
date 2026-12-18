import { Component, DestroyRef, OnInit, computed, effect, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { IonButton, IonContent, IonInput } from '@ionic/angular/standalone';
import { TranslatePipe } from '@ngx-translate/core';
import { TRAINER_AVATARS } from '../../../core/models/trainer.model';
import type { LobbyRoom } from '../../../core/multiplayer/protocol-online';
import { isValidOnlineName } from '../../../core/multiplayer/online-name';
import { SessionService } from '../../../core/multiplayer/session.service';
import { SettingsService } from '../../../core/services/settings.service';
import { TrainerImageDirective } from '../../../shared/trainer-image/trainer-image.directive';
import { AuthService } from '../../../core/auth/auth.service';
import { AuthDialogComponent } from './auth-dialog.component';
import { ONLINE_SESSION, type OnlineSessionApi } from './online-session.api';
import { LobbyPlayerListComponent } from './lobby-player-list.component';
import { LobbyRoomListComponent } from './lobby-room-list.component';
import { CreateRoomDialogComponent, type CreateRoomRequest } from './create-room-dialog.component';
import { JoinCodeDialogComponent, type JoinCodeRequest } from './join-code-dialog.component';
import { RandomBattleDialogComponent, type QueueRequest } from './random-battle-dialog.component';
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
    AuthDialogComponent,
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
  /** Account login (optional; the lobby works as a guest without it). */
  readonly auth = inject(AuthService);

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

  /** "Anmelden oder registrieren" sheet. */
  readonly authDialog = signal(false);
  /** Last account nickname this page reacted to (undefined = never synced). */
  private syncedAccountName: string | null | undefined = undefined;

  /** Profile editing (nickname + sprite, sent with setProfile). */
  readonly profileEditing = signal(false);
  readonly profileName = signal('');
  readonly profileAvatar = signal(this.settings.trainerAvatar());
  readonly profileNameValid = computed(() => isValidOnlineName(this.profileName().trim()));

  /** The own entry of the player list (the server may have shortened / suffixed the name). */
  readonly selfPlayer = computed(() => {
    const id = this.online.selfId();
    return id === null ? null : this.online.players().find((p) => p.id === id) ?? null;
  });
  /** What the "Du" card at the top shows: the listed entry, else the guest profile. */
  readonly selfDisplay = computed(() => {
    const listed = this.selfPlayer();
    const profile = this.online.profile();
    return {
      name: listed?.name ?? profile?.name ?? '',
      avatarId: listed?.avatarId ?? profile?.avatarId ?? this.settings.trainerAvatar(),
    };
  });

  constructor() {
    // A joined room or found match starts the battle through the session.
    effect(() => {
      if (this.session.phase() === 'battle' && this.session.hasPendingBattle()) {
        void this.router.navigateByUrl('/battle');
      }
    });

    // A finished login (or logout) re-says `hello`: the server only reads the
    // session token there, so the account name and the "registered" marker
    // reach the lobby on a fresh connection.
    effect(() => {
      const nickname = this.auth.nickname();
      if (nickname === this.syncedAccountName) return;
      const first = this.syncedAccountName === undefined;
      this.syncedAccountName = nickname;
      if (nickname !== null) this.profileName.set(nickname);
      // Before the first resolution there is nothing to re-negotiate.
      if (first) return;
      void this.online.refreshAccount().catch(() => undefined);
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
    this.resetProfileEdit();
    if (this.online.status() === 'offline') {
      // Errors surface through lastError; the page stays usable offline.
      this.online.connect().catch(() => undefined);
    } else {
      // Name or sprite may have changed on the settings page meanwhile.
      this.online.syncProfile();
    }
  }

  /** Opens the login / account sheet and refreshes the provider list. */
  openAuth(): void {
    void this.auth.loadProviders();
    this.authDialog.set(true);
  }

  /** "Bearbeiten" toggles the guest profile editor, starting from the current profile. */
  toggleProfileEdit(): void {
    if (!this.profileEditing()) this.resetProfileEdit();
    this.profileEditing.set(!this.profileEditing());
  }

  private resetProfileEdit(): void {
    const profile = this.online.profile();
    this.profileName.set(profile?.name ?? '');
    this.profileAvatar.set(profile?.avatarId ?? this.settings.trainerAvatar());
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
    if (!isValidOnlineName(name)) return;
    // The account owns its name on the server; a local rename would be undone
    // on the next login anyway, so the editor is closed for it.
    if (this.auth.signedIn()) return;
    this.online.setProfile(name, this.profileAvatar());
    this.profileEditing.set(false);
  }

  /** Back to the main menu: the online lobby is its own entry there, not part of local multiplayer. */
  back(): void {
    void this.router.navigateByUrl('/start');
  }
}
