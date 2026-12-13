import { Component, computed, effect, inject, input, output, signal } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import type { CupDex, CupRuleset } from '../../../core/cups/cup-ruleset';
import { frontSpritePath } from '../../../core/models/pokemon.model';
import type { TeamPokemon } from '../../../core/models/team.model';
import { GameNameService } from '../../../core/services/game-name.service';
import { TeamLegalityService } from '../../../core/services/team-legality.service';
import { CupIssueTextService } from '../cup-issue-text.service';

/**
 * Bottom sheet for picking exactly `size` Pokémon of the active team for a cup
 * (docs/cups-concept.md, 2.11). The tap order is the party order; Pokémon the
 * ruleset forbids are greyed out with the reason, and team-wide rules (one
 * legendary at most, no species twice) are checked on the selection.
 */
@Component({
  selector: 'app-cup-team-pick',
  standalone: true,
  imports: [TranslatePipe],
  templateUrl: './cup-team-pick.component.html',
  styleUrl: './cup-team-pick.component.scss',
})
export class CupTeamPickComponent {
  private readonly gn = inject(GameNameService);
  private readonly issueText = inject(CupIssueTextService);
  private readonly legality = inject(TeamLegalityService);
  /** Counts validation runs so a stale async result cannot overwrite a newer one. */
  private run = 0;

  readonly team = input.required<TeamPokemon[]>();
  readonly size = input.required<number>();
  readonly ruleset = input.required<CupRuleset>();
  readonly dex = input.required<CupDex>();
  readonly confirmed = output<TeamPokemon[]>();
  readonly closed = output<void>();

  readonly spritePath = frontSpritePath;

  /**
   * Strict online-legality problems of the picked-from team (W4-B), German
   * reasons like the online lobby's. The marker is informational: cups run
   * offline, picking stays possible for an illegal team.
   */
  readonly onlineProblems = signal<string[]>([]);

  constructor() {
    effect(() => {
      void this.revalidate(this.team());
    });
  }

  /** Picked team slots, in tap order. */
  readonly picked = signal<number[]>([]);

  /** Each slot with its per-Pokémon issues (empty = selectable). */
  readonly rows = computed(() =>
    this.team().map((mon, slot) => {
      const issues = this.ruleset().monIssues(mon, this.dex());
      const reason: string | null = this.issueText.lines(issues)[0] ?? null;
      return { mon, slot, name: this.gn.species(mon.speciesNum, mon.name), reason };
    })
  );

  readonly selection = computed(() => this.picked().map((slot) => this.team()[slot]));

  /** Team-wide problems of the current selection. */
  readonly selectionIssues = computed(() =>
    this.issueText.lines(this.ruleset().teamIssues(this.selection(), this.dex()))
  );

  readonly canConfirm = computed(
    () => this.picked().length === this.size() && !this.selectionIssues().length
  );

  /** Strict online-legality check of the picked-from team (W4-B). */
  private async revalidate(team: TeamPokemon[]): Promise<void> {
    const run = ++this.run;
    const problems = await this.legality.problems(team);
    if (run === this.run) this.onlineProblems.set(problems.map((p) => p.reason));
  }

  order(slot: number): number {
    return this.picked().indexOf(slot) + 1;
  }

  toggle(slot: number, blocked: boolean): void {
    const list = this.picked();
    if (list.includes(slot)) this.picked.set(list.filter((s) => s !== slot));
    else if (!blocked && list.length < this.size()) this.picked.set([...list, slot]);
  }

  confirm(): void {
    if (this.canConfirm()) this.confirmed.emit(this.selection());
  }
}
