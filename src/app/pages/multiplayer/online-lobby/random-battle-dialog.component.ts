import { Component, computed, inject, input, output, signal } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import type { BattleFormat } from '../../../core/battle/battle-format';
import type { OnlineMode } from '../../../core/multiplayer/protocol-online';
import type { SavedTeam } from '../../../core/models/team.model';
import { LanguageService } from '../../../core/services/language.service';
import { OnlineTeamPickComponent } from './online-team-pick.component';

/** What "Zufallskampf" sends: queue choice plus the validated team. */
export interface QueueRequest {
  mode: OnlineMode;
  format: BattleFormat;
  team: SavedTeam;
}

/**
 * "Zufallskampf" sheet (doc §F): mode and format, the team to use (the
 * active team preselected by the team pick) and, live from the lobby's
 * `queueCounts`, how many players are searching for exactly this choice.
 */
@Component({
  selector: 'app-random-battle-dialog',
  standalone: true,
  imports: [TranslatePipe, OnlineTeamPickComponent],
  templateUrl: './random-battle-dialog.component.html',
  styleUrl: './random-battle-dialog.component.scss',
})
export class RandomBattleDialogComponent {
  private readonly lang = inject(LanguageService);

  /** Keyed `"<mode>/<format>"` (lobbySnapshot.queueCounts). */
  readonly queueCounts = input.required<Record<string, number>>();

  readonly confirmed = output<QueueRequest>();
  readonly closed = output<void>();

  readonly mode = signal<OnlineMode>('pvp-1v1');
  readonly format = signal<BattleFormat>('singles');
  readonly teamValid = signal(false);
  readonly team = signal<SavedTeam | null>(null);

  readonly modes: OnlineMode[] = ['pvp-1v1', 'coop'];
  readonly formats: BattleFormat[] = ['singles', 'doubles'];

  readonly searchingCount = computed(() => this.queueCounts()[this.queueKey()] ?? 0);
  readonly searchingLabel = computed(() =>
    this.lang.t('onlineLobby.queue.searching', { count: this.searchingCount() })
  );

  readonly canConfirm = computed(() => this.teamValid() && this.team() !== null);

  private queueKey(): string {
    return `${this.mode()}/${this.format()}`;
  }

  onTeamPicked(selection: { team: SavedTeam | null; valid: boolean }): void {
    this.team.set(selection.team);
    this.teamValid.set(selection.valid);
  }

  confirm(): void {
    const team = this.team();
    if (!this.canConfirm() || !team) return;
    this.confirmed.emit({ mode: this.mode(), format: this.format(), team });
  }
}
