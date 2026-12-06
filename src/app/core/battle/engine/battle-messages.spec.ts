import { MOVE_LIBRARY, Move } from '../../models/move.model';
import { L, LogLine, LogTextDeps, joinLines, renderLog } from '../log-line';
import { chargeMessage, statChangeMessage } from './battle-messages';

const move = (id: string): Move => MOVE_LIBRARY.find((m) => m.showdownId === id)!;

/** Translations for the keys the spec exercises (mirrors public/assets/i18n/*.json). */
const DE: Record<string, string> = {
  'battle.log.charge.fly': '{{name}} flog empor!',
  'battle.log.charge.generic': '{{name}} lädt {{move}} auf!',
  'battle.log.usesMove': '{{name}} setzt {{move}} ein!',
  'battle.log.sendOutNpc': '{{npc}} schickt {{names}} in den Kampf!',
  'battle.log.and': ' und ',
  'stat.atk': 'Angriff',
  'stat.def': 'Verteidigung',
  'battle.log.stat.up': '{{name}}s {{stat}} steigt!',
  'battle.log.stat.upStrong': '{{name}}s {{stat}} steigt stark!',
  'battle.log.stat.downExtreme': '{{name}}s {{stat}} sinkt extrem!',
  'battle.log.stat.cappedUp': '{{name}}s {{stat}} kann nicht weiter erhöht werden!',
  'battle.log.stat.cappedDown': '{{name}}s {{stat}} kann nicht weiter gesenkt werden!',
};
const EN: Record<string, string> = {
  'battle.log.usesMove': '{{name}} used {{move}}!',
};

const deps = (dict: Record<string, string>, names: Record<string, string>): LogTextDeps => ({
  t: (key, params) => (dict[key] ?? key).replace(/{{(\w+)}}/g, (_, k) => String(params?.[k] ?? '')),
  species: (num, fallback) => names[`#${num}`] ?? fallback ?? `#${num}`,
  move: (id, fallback) => names[id] ?? fallback ?? id,
  item: (id) => names[id] ?? id,
  ability: (id) => names[id] ?? id,
});
const german = deps(DE, { '#6': 'Glurak', '#18': 'Tauboss', '#3': 'Bisaflor', flamethrower: 'Flammenwurf' });
const english = deps(EN, { '#6': 'Charizard', flamethrower: 'Flamethrower' });

const de = (line: LogLine | null) => renderLog(line, german);
const glurak = { species: 6 };
const tauboss = { species: 18 };

describe('battle messages', () => {
  it('uses the move-specific charge line, else a generic one', () => {
    expect(de(chargeMessage(tauboss, move('fly')))).toBe('Tauboss flog empor!');
    const generic = { ...move('fly'), showdownId: 'unknowncharge', name: 'Testattacke' };
    expect(de(chargeMessage(tauboss, generic))).toBe('Tauboss lädt Testattacke auf!');
  });

  it('describes stat-stage changes by size and direction', () => {
    expect(de(statChangeMessage(glurak, { stat: 'atk', delta: 1, capped: false }))).toBe('Gluraks Angriff steigt!');
    expect(de(statChangeMessage(glurak, { stat: 'atk', delta: 2, capped: false }))).toBe(
      'Gluraks Angriff steigt stark!',
    );
    expect(de(statChangeMessage(glurak, { stat: 'def', delta: -3, capped: false }))).toBe(
      'Gluraks Verteidigung sinkt extrem!',
    );
    expect(de(statChangeMessage(glurak, { stat: 'atk', delta: 1, capped: true }))).toBe(
      'Gluraks Angriff kann nicht weiter erhöht werden!',
    );
    expect(de(statChangeMessage(glurak, { stat: 'atk', delta: -1, capped: true }))).toBe(
      'Gluraks Angriff kann nicht weiter gesenkt werden!',
    );
  });
});

describe('log lines', () => {
  const uses = L('battle.log.usesMove', { name: glurak, move: { move: 'flamethrower' } });

  it('render the same line in each viewer’s language', () => {
    expect(renderLog(uses, german)).toBe('Glurak setzt Flammenwurf ein!');
    expect(renderLog(uses, english)).toBe('Charizard used Flamethrower!');
  });

  it('survive a JSON round trip (multiplayer)', () => {
    expect(renderLog(JSON.parse(JSON.stringify(uses)), german)).toBe('Glurak setzt Flammenwurf ein!');
  });

  it('join lines with a space and lists with the localized "and"', () => {
    expect(de(joinLines(uses, null, statChangeMessage(glurak, { stat: 'atk', delta: 1, capped: false })))).toBe(
      'Glurak setzt Flammenwurf ein! Gluraks Angriff steigt!',
    );
    expect(de(L('battle.log.sendOutNpc', { npc: 'Rocko', names: { list: [glurak, { species: 3 }] } }))).toBe(
      'Rocko schickt Glurak und Bisaflor in den Kampf!',
    );
  });

  it('fall back to the sender’s name for unknown species and render nothing for no line', () => {
    expect(renderLog(L('battle.log.usesMove', { name: { species: 9999, name: 'Fakemon' }, move: 'X' }), english)).toBe(
      'Fakemon used X!',
    );
    expect(de(null)).toBe('');
  });
});
