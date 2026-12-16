import { Component, computed, effect, inject, output, signal } from '@angular/core';
import { IonSelect, IonSelectOption } from '@ionic/angular/standalone';
import { TranslatePipe } from '@ngx-translate/core';
import { teamProblemText } from '../../../core/multiplayer/team-problem-text';
import { TeamProblem, validateTeam } from '../../../core/multiplayer/team-validation';
import { LanguageService } from '../../../core/services/language.service';
import { DexDataService } from '../../../core/services/dex-data.service';
import { TeamService } from '../../../core/services/team.service';
import type { SavedTeam } from '../../../core/models/team.model';

/** What the dialogs need from the team pick: the chosen team and whether it may go online. */
export interface TeamPickSelection {
  team: SavedTeam | null;
  valid: boolean;
}

/**
 * Team choice for the online dialogs (doc §F): one of the saved teams (the
 * active one preselected), validated with the shared strict validator before
 * anything is sent — an illegal team never reaches the server. The
 * validation's problems are listed below the selector in the UI language.
 */
@Component({
  selector: 'app-online-team-pick',
  standalone: true,
  imports: [IonSelect, IonSelectOption, TranslatePipe],
  templateUrl: './online-team-pick.component.html',
  styleUrl: './online-team-pick.component.scss',
})
export class OnlineTeamPickComponent {
  private readonly teamsService = inject(TeamService);
  private readonly dexData = inject(DexDataService);
  private readonly lang = inject(LanguageService);
  /** The raw problems of the last validation (translated by {@link problems}). */
  private readonly rawProblems = signal<TeamProblem[]>([]);
  /** Counts validation runs so a stale async result cannot overwrite a newer one. */
  private run = 0;

  readonly teams = this.teamsService.teams;
  readonly selectedId = signal<string | null>(this.teamsService.activeTeamId());
  /** The problems as sentences in the UI language (follows a language switch). */
  readonly problems = computed(() => {
    const lang = this.lang.current();
    return this.rawProblems().map((p) => teamProblemText(p, lang, (key, params) => this.lang.t(key, params)));
  });
  readonly validating = signal(false);
  readonly selectionChange = output<TeamPickSelection>();

  constructor() {
    // (Re)validate whenever the selection or the saved teams change, so a
    // deleted team cannot stay "valid" and the preselected one is checked
    // as soon as the component exists.
    effect(() => {
      this.teams();
      this.selectedId();
      void this.revalidate();
    });
  }

  selected(): SavedTeam | null {
    return this.teams().find((t) => t.id === this.selectedId()) ?? null;
  }

  select(ev: Event): void {
    const value = (ev as CustomEvent<{ value?: string }>).detail.value;
    if (typeof value === 'string' && this.teams().some((t) => t.id === value)) {
      this.selectedId.set(value);
    }
  }

  /** Strict validation (plan W1-C): the team must be buildable in the team builder. */
  private async revalidate(): Promise<void> {
    const run = ++this.run;
    const team = this.selected();
    if (!team) {
      this.rawProblems.set([]);
      this.selectionChange.emit({ team: null, valid: false });
      return;
    }
    this.validating.set(true);
    try {
      const result = await validateTeam(team.pokemon, {
        strict: true,
        dex: await this.dexData.dexSource(),
      });
      if (run !== this.run) return;
      if (result.ok) {
        this.rawProblems.set([]);
        this.selectionChange.emit({ team, valid: true });
      } else {
        this.rawProblems.set(result.problems);
        this.selectionChange.emit({ team, valid: false });
      }
    } catch {
      if (run === this.run) {
        this.rawProblems.set([
          { index: -1, reason: 'Das Team konnte nicht geprüft werden.', key: 'onlineLobby.team.checkFailed' },
        ]);
        this.selectionChange.emit({ team, valid: false });
      }
    } finally {
      if (run === this.run) this.validating.set(false);
    }
  }
}
