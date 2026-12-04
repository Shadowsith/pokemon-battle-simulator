import { Injectable, inject } from '@angular/core';
import type { CupIssue } from '../../core/cups/cup-ruleset';
import { GameNameService } from '../../core/services/game-name.service';
import { LanguageService } from '../../core/services/language.service';

/** Turns a ruleset's issues into sentences in the viewer's language. */
@Injectable({ providedIn: 'root' })
export class CupIssueTextService {
  private readonly lang = inject(LanguageService);
  private readonly gn = inject(GameNameService);

  text(issue: CupIssue): string {
    this.lang.current(); // re-evaluate in computed() / templates on a language switch
    return this.lang.t(issue.key, {
      name: issue.speciesNum !== undefined ? this.gn.species(issue.speciesNum) : '',
      move: issue.moveId ? this.gn.move(issue.moveId) : '',
    });
  }

  /** A plain cup text with params (language-reactive like `text`). */
  textWith(key: string, params: Record<string, string | number>): string {
    this.lang.current();
    return this.lang.t(key, params);
  }

  /** Distinct sentences of a list of issues. */
  lines(issues: readonly CupIssue[]): string[] {
    return [...new Set(issues.map((i) => this.text(i)))];
  }
}
