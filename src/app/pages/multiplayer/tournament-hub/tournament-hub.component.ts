import { Component, computed, inject, output, signal } from '@angular/core';
import { Router } from '@angular/router';
import { IonButton } from '@ionic/angular/standalone';
import { TranslatePipe } from '@ngx-translate/core';
import { roundLabelKey, seatEntrantId } from '../../../core/models/tournament.model';
import { SessionService } from '../../../core/multiplayer/session.service';
import { LanguageService } from '../../../core/services/language.service';
import { TournamentBracketComponent } from '../../tournament/tournament-bracket/tournament-bracket.component';
import { TournamentOpponentComponent } from '../../tournament/tournament-opponent/tournament-opponent.component';
import { TournamentTeamSheetComponent } from '../../tournament/tournament-team-sheet/tournament-team-sheet.component';

/**
 * Multiplayer tournament hub (docs/tournament-concept.md, part B): the shared
 * bracket and this device's next match. NPC matches open the battle screen as
 * a local fight; the final (both players) starts once both asked for it.
 */
@Component({
  selector: 'app-tournament-hub',
  standalone: true,
  imports: [
    IonButton,
    TranslatePipe,
    TournamentBracketComponent,
    TournamentOpponentComponent,
    TournamentTeamSheetComponent,
  ],
  templateUrl: './tournament-hub.component.html',
  styleUrl: './tournament-hub.component.scss',
})
export class TournamentHubComponent {
  private readonly router = inject(Router);
  private readonly lang = inject(LanguageService);
  readonly session = inject(SessionService);

  /** Leave the session (the page owns the navigation). */
  readonly left = output<void>();

  readonly tournament = this.session.tournament;
  readonly bracket = this.session.tournamentBracket;
  readonly me = this.session.tournamentSeat;
  readonly myId = computed(() => seatEntrantId(this.session.mySeat()));
  /** Entrant ids of all human players, for the bracket's markers. */
  readonly humanIds = computed(() => this.humans().map((e) => e.id));
  /** Entrant whose team is shown in the sheet. */
  readonly shownId = signal<string | null>(null);

  readonly nextKey = computed(() => {
    const s = this.me();
    return s?.kind === 'fight' ? `${s.round}:${s.index}` : null;
  });

  /** "Halbfinale" etc. for this device's next match (recomputed on language change). */
  readonly roundLabel = computed(() => {
    this.lang.current();
    const s = this.me();
    const b = this.bracket();
    return s?.kind === 'fight' && b ? this.lang.t(roundLabelKey(s.round, b.roundCount), { n: s.round + 1 }) : '';
  });

  /** All human entrants (this device's own highlighted in the bracket). */
  readonly humans = computed(() => this.tournament()?.entrants.filter((e) => e.isPlayer) ?? []);

  /** The PvP matches running right now ("round:index"), shown in the bracket. */
  readonly running = this.session.running;

  /** How many PvP battles run on the host right now (the host's hub note). */
  readonly runningCount = computed(() => this.session.running().length);

  readonly champion = computed(() => {
    const id = this.bracket()?.champion() ?? null;
    return this.tournament()?.entrants.find((e) => e.id === id) ?? null;
  });

  readonly shown = computed(() => {
    const e = this.tournament()?.entrants.find((x) => x.id === this.shownId());
    return e && !e.isPlayer ? e : null;
  });

  fight(): void {
    if (this.session.fightTournament()) void this.router.navigateByUrl('/battle');
  }
}
