import { Component, OnInit, computed, effect, inject, input, output, signal } from '@angular/core';
import { IonInput } from '@ionic/angular/standalone';
import { TranslatePipe } from '@ngx-translate/core';
import { AuthService, type NicknameAnswer } from '../../../core/auth/auth.service';
import { isValidOnlineName } from '../../../core/multiplayer/online-name';

/** What the dialog knows about the typed nickname. */
type NameCheck = 'idle' | 'checking' | 'free' | 'taken' | 'invalid' | 'unknown';

/**
 * "Anmelden oder registrieren" sheet (docs/multiplayer-server-concept.md,
 * "Login modes"). One dialog for both: the provider decides whether it is a
 * first login (an account is created under the chosen nickname) or a returning
 * one. Signed in, the sheet shows the account, "Abmelden" and "Konto löschen".
 *
 * The nickname is picked here and checked against the server **before** the
 * dialog sends anyone to a provider (`POST /auth/nickname`), so a name clash
 * does not surface after the OAuth round trip. A returning account keeps its
 * registered name whatever is typed.
 *
 * Nothing here is required to play — closing the sheet keeps the guest mode.
 */
@Component({
  selector: 'app-auth-dialog',
  standalone: true,
  imports: [IonInput, TranslatePipe],
  templateUrl: './auth-dialog.component.html',
  styleUrl: './auth-dialog.component.scss',
})
export class AuthDialogComponent implements OnInit {
  readonly closed = output<void>();
  readonly auth = inject(AuthService);

  /** Prefill of the nickname field: the guest name the lobby already shows. */
  readonly initialName = input('');

  /** Two-step confirmation before the account is deleted. */
  readonly confirmDelete = signal(false);

  /** The nickname the account will get; empty means "name it after the provider". */
  readonly name = signal('');
  readonly nameCheck = signal<NameCheck>('idle');
  /** Delay before the server is asked, so typing does not fire a request per key. */
  checkDebounceMs = 400;

  readonly hasProviders = computed(() => this.auth.providers().length > 0);
  /** Client-side rules; the server decides the rest (block list, uniqueness). */
  readonly nameWellFormed = computed(() => isValidOnlineName(this.name().trim()));
  /** A login may start once the name is well-formed and the server did not object. */
  readonly canSignIn = computed(() => {
    const check = this.nameCheck();
    return (
      this.nameWellFormed() && check !== 'checking' && check !== 'taken' && check !== 'invalid'
    );
  });
  /** i18n key of the line under the field, or null. */
  readonly nameHint = computed(() => {
    switch (this.nameCheck()) {
      case 'checking':
        return 'auth.nickname.checking';
      case 'taken':
        return 'auth.nickname.taken';
      case 'invalid':
        return 'auth.nickname.invalid';
      default:
        return this.nameWellFormed() ? null : 'auth.nickname.invalid';
    }
  });

  constructor() {
    // Debounced check of every change of the field. The effect only reads the
    // name, so its own writes to `nameCheck` do not restart it.
    effect((onCleanup) => {
      const name = this.name().trim();
      if (!isValidOnlineName(name)) {
        this.nameCheck.set(name.length === 0 ? 'idle' : 'invalid');
        return;
      }
      this.nameCheck.set('checking');
      const timer = setTimeout(() => void this.checkName(name), this.checkDebounceMs);
      onCleanup(() => clearTimeout(timer));
    });
  }

  ngOnInit(): void {
    this.name.set(this.initialName());
  }

  onNameInput(ev: Event): void {
    this.name.set((ev as CustomEvent<{ value?: string }>).detail.value ?? '');
  }

  /** Asks the server about a name; a reached-but-failing server never blocks. */
  private async checkName(name: string): Promise<void> {
    const answer: NicknameAnswer | null = await this.auth.checkNickname(name);
    // The field may have changed while the request was running.
    if (this.name().trim() !== name) return;
    if (answer === null) {
      this.nameCheck.set('unknown');
      return;
    }
    if (answer.available) {
      this.nameCheck.set('free');
      return;
    }
    this.nameCheck.set(answer.reason === 'taken' ? 'taken' : 'invalid');
  }

  signIn(provider: string): void {
    if (!this.canSignIn()) return;
    // The web build leaves the app here and comes back with the code; an app
    // shell keeps the sheet open and waits for the polled session, so the
    // dialog reports progress through `auth.busy()`.
    void this.auth.startSignIn(provider, this.name().trim());
  }

  async signOut(): Promise<void> {
    await this.auth.signOut();
  }

  async deleteAccount(): Promise<void> {
    if (!this.confirmDelete()) {
      this.confirmDelete.set(true);
      return;
    }
    await this.auth.deleteAccount();
    this.confirmDelete.set(false);
    if (!this.auth.signedIn()) this.closed.emit();
  }

  cancelDelete(): void {
    this.confirmDelete.set(false);
  }
}
