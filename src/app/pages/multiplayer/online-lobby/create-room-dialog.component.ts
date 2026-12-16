import { Component, computed, inject, output, signal } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import type { BattleFormat } from '../../../core/battle/battle-format';
import { ONLINE_MODES, type OnlineMode } from '../../../core/multiplayer/protocol-online';
import type { SavedTeam } from '../../../core/models/team.model';
import { OnlineTeamPickComponent } from './online-team-pick.component';

/** What "Raum erstellen" sends: the room options plus the validated team. */
export interface CreateRoomRequest {
  mode: OnlineMode;
  format: BattleFormat;
  visibility: 'public' | 'private';
  team: SavedTeam;
}

/**
 * "Raum erstellen" sheet (doc §E): mode, format and visibility, plus the
 * team pick with its strict online validation. Emits the request only with
 * a team the shared validator accepts.
 */
@Component({
  selector: 'app-create-room-dialog',
  standalone: true,
  imports: [TranslatePipe, OnlineTeamPickComponent],
  templateUrl: './create-room-dialog.component.html',
  styleUrl: './create-room-dialog.component.scss',
})
export class CreateRoomDialogComponent {
  readonly confirmed = output<CreateRoomRequest>();
  readonly closed = output<void>();

  readonly mode = signal<OnlineMode>('pvp-1v1');
  readonly format = signal<BattleFormat>('singles');
  readonly visibility = signal<'public' | 'private'>('public');
  readonly teamValid = signal(false);
  readonly team = signal<SavedTeam | null>(null);

  /** PvP 1 vs 1, PvP 2 vs 2 (four players, always doubles) and coop vs NPC. */
  readonly modes: readonly OnlineMode[] = ONLINE_MODES;
  readonly formats: BattleFormat[] = ['singles', 'doubles'];

  readonly canConfirm = computed(() => this.teamValid() && this.team() !== null);

  onTeamPicked(selection: { team: SavedTeam | null; valid: boolean }): void {
    this.team.set(selection.team);
    this.teamValid.set(selection.valid);
  }

  confirm(): void {
    const team = this.team();
    if (!this.canConfirm() || !team) return;
    this.confirmed.emit({
      mode: this.mode(),
      format: this.format(),
      visibility: this.visibility(),
      team,
    });
  }
}
