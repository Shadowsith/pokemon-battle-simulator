import { Component, computed, inject, output, signal } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { AuthService } from '../../../core/auth/auth.service';

/**
 * "Anmelden oder registrieren" sheet (docs/multiplayer-server-concept.md,
 * "Login modes"). One dialog for both: the provider decides whether it is a
 * first login (an account is created, with a unique nickname) or a returning
 * one. Signed in, the sheet shows the account, "Abmelden" and "Konto löschen".
 *
 * Nothing here is required to play — closing the sheet keeps the guest mode.
 */
@Component({
  selector: 'app-auth-dialog',
  standalone: true,
  imports: [TranslatePipe],
  templateUrl: './auth-dialog.component.html',
  styleUrl: './auth-dialog.component.scss',
})
export class AuthDialogComponent {
  readonly closed = output<void>();
  readonly auth = inject(AuthService);

  /** Two-step confirmation before the account is deleted. */
  readonly confirmDelete = signal(false);

  readonly hasProviders = computed(() => this.auth.providers().length > 0);

  signIn(provider: string): void {
    // The web build leaves the app here and comes back with the code; an app
    // shell keeps the sheet open and waits for the polled session, so the
    // dialog reports progress through `auth.busy()`.
    void this.auth.startSignIn(provider);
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
