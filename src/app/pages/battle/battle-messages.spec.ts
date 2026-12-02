import { MOVE_LIBRARY, Move } from '../../core/models/move.model';
import { Translator } from '../../core/models/language.model';
import { chargeMessage, statChangeMessage } from './battle-messages';

const move = (id: string): Move => MOVE_LIBRARY.find((m) => m.showdownId === id)!;

/** German translations for the keys the spec exercises (mirrors public/assets/i18n/de.json). */
const DE: Record<string, string> = {
  'battle.log.charge.fly': '{{name}} flog empor!',
  'battle.log.charge.generic': '{{name}} lädt {{move}} auf!',
  'stat.atk': 'Angriff',
  'stat.def': 'Verteidigung',
  'battle.log.stat.up': '{{name}}s {{stat}} steigt!',
  'battle.log.stat.upStrong': '{{name}}s {{stat}} steigt stark!',
  'battle.log.stat.downExtreme': '{{name}}s {{stat}} sinkt extrem!',
  'battle.log.stat.cappedUp': '{{name}}s {{stat}} kann nicht weiter erhöht werden!',
  'battle.log.stat.cappedDown': '{{name}}s {{stat}} kann nicht weiter gesenkt werden!',
};

const german: Translator = (key, params) =>
  (DE[key] ?? key).replace(/{{(\w+)}}/g, (_, k) => String(params?.[k] ?? ''));

describe('battle messages', () => {
  it('uses the move-specific charge line, else a generic one', () => {
    expect(chargeMessage(german, 'Tauboss', move('fly'))).toBe('Tauboss flog empor!');
    const generic = { ...move('fly'), showdownId: 'unknowncharge', name: 'Testattacke' };
    expect(chargeMessage(german, 'Tauboss', generic)).toBe('Tauboss lädt Testattacke auf!');
  });

  it('describes stat-stage changes by size and direction', () => {
    expect(statChangeMessage(german, 'Glurak', { stat: 'atk', delta: 1, capped: false })).toBe(
      'Gluraks Angriff steigt!',
    );
    expect(statChangeMessage(german, 'Glurak', { stat: 'atk', delta: 2, capped: false })).toBe(
      'Gluraks Angriff steigt stark!',
    );
    expect(statChangeMessage(german, 'Glurak', { stat: 'def', delta: -3, capped: false })).toBe(
      'Gluraks Verteidigung sinkt extrem!',
    );
    expect(statChangeMessage(german, 'Glurak', { stat: 'atk', delta: 1, capped: true })).toBe(
      'Gluraks Angriff kann nicht weiter erhöht werden!',
    );
    expect(statChangeMessage(german, 'Glurak', { stat: 'atk', delta: -1, capped: true })).toBe(
      'Gluraks Angriff kann nicht weiter gesenkt werden!',
    );
  });
});
