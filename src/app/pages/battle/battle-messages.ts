import { Move } from '../../core/models/move.model';
import { Translator } from '../../core/models/language.model';
import { StatChange } from '../../core/services/stat-change.service';

const CHARGE_KEYS: Record<string, string> = {
  fly: 'fly',
  bounce: 'bounce',
  dig: 'dig',
  dive: 'dive',
  skydrop: 'skydrop',
  shadowforce: 'shadowforce',
  phantomforce: 'phantomforce',
  solarbeam: 'solarbeam',
  skyattack: 'skyattack',
  skullbash: 'skullbash',
  razorwind: 'razorwind',
  freezeshock: 'freezeshock',
  iceburn: 'iceburn',
};

/** Log line for turn 1 of a two-turn move. */
export function chargeMessage(t: Translator, name: string, move: Move): string {
  const key = CHARGE_KEYS[move.showdownId];
  return key
    ? t(`battle.log.charge.${key}`, { name })
    : t('battle.log.charge.generic', { name, move: move.name });
}

/** Log line for one stat-stage change ("Glurak's Angriff steigt stark!"). */
export function statChangeMessage(t: Translator, name: string, ch: StatChange): string {
  const stat = t(`stat.${ch.stat}`);
  if (ch.capped) {
    return t(ch.delta > 0 ? 'battle.log.stat.cappedUp' : 'battle.log.stat.cappedDown', {
      name,
      stat,
    });
  }
  const mag = Math.abs(ch.delta);
  const suffix = mag >= 3 ? 'Extreme' : mag === 2 ? 'Strong' : '';
  const dir = ch.delta > 0 ? 'up' : 'down';
  return t(`battle.log.stat.${dir}${suffix}`, { name, stat });
}
