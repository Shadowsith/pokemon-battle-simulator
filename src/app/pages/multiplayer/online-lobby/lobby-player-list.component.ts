import { Component, computed, inject, input, signal } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import type { LobbyPlayer } from '../../../core/multiplayer/protocol-online';
import { LanguageService } from '../../../core/services/language.service';
import { TrainerImageDirective } from '../../../shared/trainer-image/trainer-image.directive';
import { formatElapsed } from './elapsed';

/**
 * The lobby's player list (doc §E): sprite, nickname, "Gast" marker and a
 * status line per player. A searching player gets the spinning circle with a
 * tooltip / popover instead of a status text; under prefers-reduced-motion
 * the circle gets the `reduced-motion` class and stays still. Sorted: the own
 * entry first (matched by nickname, which the server keeps unique), then by
 * name.
 */
@Component({
  selector: 'app-lobby-player-list',
  standalone: true,
  imports: [TranslatePipe, TrainerImageDirective],
  templateUrl: './lobby-player-list.component.html',
  styleUrl: './lobby-player-list.component.scss',
})
export class LobbyPlayerListComponent {
  private readonly lang = inject(LanguageService);

  readonly players = input.required<LobbyPlayer[]>();
  /** The local player's id in `players` (marked "Du" and listed first). */
  readonly selfId = input<string | null>(null);
  /** Ticking clock (page-owned) so "seit 0:42" advances without a delta. */
  readonly now = input.required<number>();

  /** prefers-reduced-motion: the search circle does not spin. */
  readonly reducedMotion = signal(false);
  /** Player id whose search popover is open (tap on the circle). */
  readonly openInfo = signal<string | null>(null);

  readonly sorted = computed(() => {
    const self = this.selfId();
    const list = [...this.players()];
    list.sort((a, b) => {
      const aSelf = self !== null && a.id === self;
      const bSelf = self !== null && b.id === self;
      if (aSelf !== bSelf) return aSelf ? -1 : 1;
      return a.name.localeCompare(b.name, 'de');
    });
    return list;
  });

  constructor() {
    const query = window.matchMedia('(prefers-reduced-motion: reduce)');
    this.reducedMotion.set(query.matches);
    query.addEventListener('change', (e) => this.reducedMotion.set(e.matches));
  }

  statusKey(player: LobbyPlayer): string {
    return `onlineLobby.playerStatus.${player.status}`;
  }

  /** Tooltip / popover text of a searching player (doc §E). */
  searchInfo(player: LobbyPlayer): string {
    const search = player.search;
    if (!search) return '';
    return this.lang.t('onlineLobby.searchTooltip', {
      mode: this.modeLabel(search.mode),
      format: this.formatLabel(search.format),
      time: formatElapsed(search.since, this.now()),
    });
  }

  /**
   * Tooltip of the AI badge. The badge itself shows the model the agent
   * declared (`LobbyPlayer.ai`); the " (AI)" in its name is added by the
   * server and cannot be switched off.
   */
  aiTitle(player: LobbyPlayer): string {
    return this.lang.t('onlineLobby.aiModel', { model: player.ai?.model ?? '' });
  }

  modeLabel(mode: string): string {
    return this.lang.t(`multiplayer.mode.${mode}`);
  }

  formatLabel(format: string): string {
    return this.lang.t(format === 'doubles' ? 'format.doublesShort' : 'format.singlesShort');
  }

  /** Touch: a tap on the circle opens the search info as a popover. */
  toggleInfo(player: LobbyPlayer): void {
    this.openInfo.update((id) => (id === player.id ? null : player.id));
  }
}
