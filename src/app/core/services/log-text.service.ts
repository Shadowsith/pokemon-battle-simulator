import { Injectable, inject } from '@angular/core';
import { LogLine, LogTextDeps, renderLog } from '../battle/log-line';
import { bagItem } from '../models/bag-item.model';
import { GameNameService } from './game-name.service';
import { LanguageService } from './language.service';

/**
 * Renders battle {@link LogLine}s in the active UI language. Reads the
 * language signal, so a `computed` around {@link render} re-renders the
 * current line when the player switches language.
 */
@Injectable({ providedIn: 'root' })
export class LogTextService {
  private readonly lang = inject(LanguageService);
  private readonly gn = inject(GameNameService);

  private readonly deps: LogTextDeps = {
    t: (key, params) => this.lang.t(key, params),
    species: (num, fallback) => this.gn.species(num, fallback),
    move: (id, fallback) => this.gn.move(id, fallback),
    // Bag items aren't in the held-item tables; their names are i18n keys.
    item: (id) => (bagItem(id) ? this.lang.t(`bag.item.${id}.name`) : this.gn.item(id)),
    ability: (id) => this.gn.ability(id),
  };

  render(line: LogLine | null): string {
    this.lang.current(); // dependency for computed(), also for lines without names
    return renderLog(line, this.deps);
  }
}
