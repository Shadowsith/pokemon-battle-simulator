import { Component, computed, inject, input, output, signal } from '@angular/core';
import { IonButton } from '@ionic/angular/standalone';
import { TranslatePipe } from '@ngx-translate/core';
import type { LobbyRoom } from '../../../core/multiplayer/protocol-online';
import { LanguageService } from '../../../core/services/language.service';
import { TrainerImageDirective } from '../../../shared/trainer-image/trainer-image.directive';
import { formatElapsed } from './elapsed';

/**
 * The lobby's room column (doc §E) with the two tabs "Offene Räume" and
 * "Laufende Spiele", each labelled with its count. Open rooms arrive
 * newest-first from the server; running games are sorted by start (longest
 * running first). "Beitreten" is greyed out on full rooms; tapping it emits
 * the room so the page can open the join sheet with the code prefilled.
 */
@Component({
  selector: 'app-lobby-room-list',
  standalone: true,
  imports: [IonButton, TranslatePipe, TrainerImageDirective],
  templateUrl: './lobby-room-list.component.html',
  styleUrl: './lobby-room-list.component.scss',
})
export class LobbyRoomListComponent {
  private readonly lang = inject(LanguageService);

  readonly openRooms = input.required<LobbyRoom[]>();
  readonly runningRooms = input.required<LobbyRoom[]>();
  readonly now = input.required<number>();
  readonly joinRoom = output<LobbyRoom>();

  readonly tab = signal<'open' | 'running'>('open');

  /** Server order (newest first, doc §E limits). */
  readonly open = computed(() => this.openRooms());
  /** Longest running first. */
  readonly running = computed(() =>
    [...this.runningRooms()].sort((a, b) => (a.startedAt ?? 0) - (b.startedAt ?? 0))
  );

  isFull(room: LobbyRoom): boolean {
    return room.seatsTaken >= room.seatsTotal;
  }

  modeLabel(room: LobbyRoom): string {
    return this.lang.t(`multiplayer.mode.${room.mode}`);
  }

  formatLabel(room: LobbyRoom): string {
    return this.lang.t(
      room.format === 'doubles' ? 'format.doublesShort' : 'format.singlesShort'
    );
  }

  /** "Rocko vs Brock_7", in coop "Misty + Ash_99 vs NPC". */
  participantsLine(room: LobbyRoom): string {
    const own = (room.participants ?? []).filter((p) => p.side === 'player');
    const foe = (room.participants ?? []).filter((p) => p.side === 'opponent');
    const join = (names: string[]) => names.join(` ${this.lang.t('onlineLobby.and')} `);
    const foeNames = foe.map((p) => p.name);
    const ownNames = own.map((p) => p.name);
    if (!ownNames.length && !foeNames.length) return '';
    if (!foeNames.length) return join(ownNames);
    if (!ownNames.length) return join(foeNames);
    return `${join(ownNames)} ${this.lang.t('onlineLobby.vs')} ${join(foeNames)}`;
  }

  runningSince(room: LobbyRoom): string {
    return this.lang.t('onlineLobby.runningSince', {
      time: formatElapsed(room.startedAt ?? this.now(), this.now()),
    });
  }
}
