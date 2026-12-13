import { Component, computed, inject, input, output, signal } from '@angular/core';
import { IonInput } from '@ionic/angular/standalone';
import { TranslatePipe } from '@ngx-translate/core';
import type { SavedTeam } from '../../../core/models/team.model';
import { OnlineTeamPickComponent } from './online-team-pick.component';

/** What "Mit Code beitreten" sends: the room code plus the validated team. */
export interface JoinCodeRequest {
  code: string;
  team: SavedTeam;
}

/**
 * "Mit Code beitreten" sheet (doc §E): a 6-character room code (uppercased
 * while typing, only the server's code alphabet is accepted — no O, 0, I, 1,
 * L) and the team pick. Opened either blank or with a room's code prefilled
 * from the "Offene Räume" list.
 */
@Component({
  selector: 'app-join-code-dialog',
  standalone: true,
  imports: [IonInput, TranslatePipe, OnlineTeamPickComponent],
  templateUrl: './join-code-dialog.component.html',
  styleUrl: './join-code-dialog.component.scss',
})
export class JoinCodeDialogComponent {
  /** Room code prefilled from the open-rooms list (null = typed in by hand). */
  readonly presetCode = input<string | null>(null);

  readonly confirmed = output<JoinCodeRequest>();
  readonly closed = output<void>();

  readonly code = signal('');
  readonly teamValid = signal(false);
  readonly team = signal<SavedTeam | null>(null);

  /** A room from the open list joins with its own code; typing is for the rest. */
  readonly effectiveCode = computed(() => this.presetCode() ?? this.code());
  readonly codeValid = computed(() => ROOM_CODE_RE.test(this.effectiveCode()));
  readonly canConfirm = computed(() => this.codeValid() && this.teamValid() && this.team() !== null);

  onCodeInput(ev: Event): void {
    const value = (ev as CustomEvent<{ value?: string }>).detail.value ?? '';
    this.code.set(value.toUpperCase());
  }

  onTeamPicked(selection: { team: SavedTeam | null; valid: boolean }): void {
    this.team.set(selection.team);
    this.teamValid.set(selection.valid);
  }

  confirm(): void {
    const team = this.team();
    if (!this.canConfirm() || !team) return;
    this.confirmed.emit({ code: this.effectiveCode(), team });
  }
}

/** Server room codes: 6 characters, no O / 0 / I / 1 / L (plan W2-B). */
const ROOM_CODE_RE = /^[A-HJKMNP-Z2-9]{6}$/;
