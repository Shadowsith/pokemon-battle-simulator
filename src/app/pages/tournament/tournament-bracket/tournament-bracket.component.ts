import { Component, computed, input, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import type { TournamentMatch } from '../../../core/battle/tournament-bracket';
import {
  PLAYER_ENTRANT_ID,
  TournamentEntrant,
  roundLabelKey,
} from '../../../core/models/tournament.model';
import { TrainerImageDirective } from '../../../shared/trainer-image/trainer-image.directive';

interface MatchGroup {
  /** Two matches feeding the same next-round match (one for the final). */
  matches: { match: Readonly<TournamentMatch>; index: number }[];
}

/**
 * The knockout diagram: one column per round, connector lines joining each
 * pair of matches to the match they feed. Scrolls sideways on narrow screens.
 */
@Component({
  selector: 'app-tournament-bracket',
  standalone: true,
  imports: [TrainerImageDirective, TranslatePipe],
  templateUrl: './tournament-bracket.component.html',
  styleUrl: './tournament-bracket.component.scss',
})
export class TournamentBracketComponent {
  readonly rounds = input.required<readonly (readonly Readonly<TournamentMatch>[])[]>();
  readonly entrants = input.required<readonly TournamentEntrant[]>();
  /** The player's open match ("round:index"), highlighted. */
  readonly nextKey = input<string | null>(null);
  /** The entrant whose path is highlighted (this device's player). */
  readonly highlightId = input<string>(PLAYER_ENTRANT_ID);
  /** Other human entrants (multiplayer): marked with a border. */
  readonly humanIds = input<readonly string[]>([]);
  /** PvP matches running right now ("round:index"), marked as running. */
  readonly runningKeys = input<readonly string[]>([]);
  readonly entrantSelected = output<string>();

  private readonly byId = computed(() => new Map(this.entrants().map((e) => [e.id, e] as const)));

  readonly columns = computed(() => {
    const rounds = this.rounds();
    return rounds.map((matches, round) => {
      const groups: MatchGroup[] = [];
      const step = matches.length > 1 ? 2 : 1;
      for (let i = 0; i < matches.length; i += step) {
        groups.push({
          matches: matches.slice(i, i + step).map((match, k) => ({ match, index: i + k })),
        });
      }
      return { round, key: roundLabelKey(round, rounds.length), groups };
    });
  });

  entrant(id: string | null): TournamentEntrant | null {
    return id ? (this.byId().get(id) ?? null) : null;
  }

  isPlayerMatch(m: Readonly<TournamentMatch>): boolean {
    return m.a === this.highlightId() || m.b === this.highlightId();
  }

  /** A match between two humans (a PvP match) or one involving another human player. */
  isHuman(id: string | null): boolean {
    return !!id && this.humanIds().includes(id);
  }

  isRunning(round: number, index: number): boolean {
    return this.runningKeys().includes(`${round}:${index}`);
  }

  select(id: string | null): void {
    if (id) this.entrantSelected.emit(id);
  }
}
