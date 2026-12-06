/**
 * Battle log lines as data: an i18n key plus parameters, rendered into text
 * only where they are shown. The battle logic never produces finished text,
 * so every viewer (the local player, or a multiplayer guest) reads the line
 * in their own UI language, and a line survives JSON for the network.
 *
 * Plain TypeScript (no Angular), shared by the engine and the UI.
 */

/** A game-content name, localized by the viewer. `name` is a fallback for unknown ids. */
export type LogRef =
  | { species: number; name?: string }
  | { move: string; name?: string }
  | { item: string }
  | { ability: string };

/** Parameter values: plain text / numbers, game names, nested lines, or a list ("A und B"). */
export type LogParam = string | number | LogRef | LogLine | { list: LogParam[] };

/** One line: a key with parameters, or several lines shown one after another. */
export type LogLine = { key: string; params?: Record<string, LogParam> } | { join: LogLine[] };

/** A log line for `key`. */
export function L(key: string, params?: Record<string, LogParam>): LogLine {
  return params ? { key, params } : { key };
}

/** The viewer-localized name of a battling Pokémon. */
export function monRef(mon: { dexId: number; name: string }): LogRef {
  return { species: mon.dexId, name: mon.name };
}

/** The viewer-localized name of a move. */
export function moveRef(move: { showdownId: string; name: string }): LogRef {
  return { move: move.showdownId, name: move.name };
}

/** The viewer-localized name of a held item. */
export function itemRef(id: string): LogRef {
  return { item: id };
}

/** The viewer-localized name of an ability. */
export function abilityRef(id: string): LogRef {
  return { ability: id };
}

/** Several lines shown together, separated by a space (nulls are skipped). */
export function joinLines(...lines: (LogLine | null | undefined)[]): LogLine | null {
  const parts = lines.filter((l): l is LogLine => !!l);
  if (!parts.length) return null;
  return parts.length === 1 ? parts[0] : { join: parts };
}

/** What rendering needs from the viewer's language. */
export interface LogTextDeps {
  t: (key: string, params?: Record<string, unknown>) => string;
  species: (num: number, fallback?: string) => string;
  move: (id: string, fallback?: string) => string;
  item: (id: string) => string;
  ability: (id: string) => string;
}

/** Turn a line into text in the viewer's language. */
export function renderLog(line: LogLine | null, deps: LogTextDeps): string {
  if (!line) return '';
  if ('join' in line) return line.join.map((l) => renderLog(l, deps)).join(' ');
  if (!line.params) return deps.t(line.key);
  const params: Record<string, string | number> = {};
  for (const [k, v] of Object.entries(line.params)) params[k] = renderParam(v, deps);
  return deps.t(line.key, params);
}

function renderParam(p: LogParam, deps: LogTextDeps): string | number {
  if (typeof p === 'string' || typeof p === 'number') return p;
  if ('list' in p) return p.list.map((x) => renderParam(x, deps)).join(deps.t('battle.log.and'));
  if ('species' in p) return deps.species(p.species, p.name);
  if ('move' in p) return deps.move(p.move, p.name);
  if ('item' in p) return deps.item(p.item);
  if ('ability' in p) return deps.ability(p.ability);
  return renderLog(p, deps);
}
