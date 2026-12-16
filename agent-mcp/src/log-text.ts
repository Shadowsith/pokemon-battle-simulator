/**
 * Renders the engine's battle log lines (i18n key + params, `log-line.ts`)
 * into plain text for an agent, with the app's own translation files and the
 * shared game-name tables — the Node counterpart of the app's
 * `LogTextService` (which needs Angular).
 */

import { readFileSync } from 'node:fs';
import { type LogLine, renderLog } from '../../src/app/core/battle/log-line';
import { bagItem } from '../../src/app/core/models/bag-item.model';
import {
  abilityNameFor,
  itemNameFor,
  moveNameFor,
  speciesNameFor,
} from '../../src/app/core/models/game-names';
import type { Language } from '../../src/app/core/models/language.model';

type Dictionary = { [key: string]: string | Dictionary };

const I18N_DIR = new URL('../../public/assets/i18n/', import.meta.url);

export class LogText {
  private static readonly cache = new Map<Language, Dictionary>();
  private readonly dict: Dictionary;

  constructor(readonly lang: Language = 'en') {
    let dict = LogText.cache.get(lang);
    if (!dict) {
      dict = JSON.parse(readFileSync(new URL(`${lang}.json`, I18N_DIR), 'utf8')) as Dictionary;
      LogText.cache.set(lang, dict);
    }
    this.dict = dict;
  }

  /** One log line as text ('' for null). */
  render(line: LogLine | null | undefined): string {
    return renderLog(line ?? null, {
      t: (key, params) => this.t(key, params),
      species: (num, fallback) => speciesNameFor(num, this.lang, fallback),
      move: (id, fallback) => moveNameFor(id, this.lang, fallback),
      item: (id) => (bagItem(id) ? this.t(`bag.item.${id}.name`) : itemNameFor(id, this.lang)),
      ability: (id) => abilityNameFor(id, this.lang),
    });
  }

  /** A species name in this language. */
  species(num: number, fallback?: string): string {
    return speciesNameFor(num, this.lang, fallback);
  }

  /** A move name in this language. */
  move(id: string, fallback?: string): string {
    return moveNameFor(id, this.lang, fallback);
  }

  /** A held item name in this language. */
  item(id: string): string {
    return itemNameFor(id, this.lang);
  }

  /** An ability name in this language. */
  ability(id: string): string {
    return abilityNameFor(id, this.lang);
  }

  /** ngx-translate style lookup: dotted key, `{{param}}` interpolation; unknown keys stay as the key. */
  t(key: string, params?: Record<string, unknown>): string {
    let node: string | Dictionary | undefined = this.dict;
    for (const part of key.split('.')) {
      node = typeof node === 'object' ? node[part] : undefined;
      if (node === undefined) return key;
    }
    if (typeof node !== 'string') return key;
    if (!params) return node;
    return node.replace(/\{\{\s*([\w.]+)\s*\}\}/g, (match, name: string) =>
      name in params ? String(params[name]) : match,
    );
  }
}
