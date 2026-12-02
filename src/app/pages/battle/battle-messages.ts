import { Move } from '../../core/models/move.model';
import { L, LogLine, LogRef, moveRef } from '../../core/battle/log-line';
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
export function chargeMessage(name: LogRef, move: Move): LogLine {
  const key = CHARGE_KEYS[move.showdownId];
  return key
    ? L(`battle.log.charge.${key}`, { name })
    : L('battle.log.charge.generic', { name, move: moveRef(move) });
}

/** Log line for one stat-stage change ("Glurak's Angriff steigt stark!"). */
export function statChangeMessage(name: LogRef, ch: StatChange): LogLine {
  const stat = L(`stat.${ch.stat}`);
  if (ch.capped) {
    return L(ch.delta > 0 ? 'battle.log.stat.cappedUp' : 'battle.log.stat.cappedDown', {
      name,
      stat,
    });
  }
  const mag = Math.abs(ch.delta);
  const suffix = mag >= 3 ? 'Extreme' : mag === 2 ? 'Strong' : '';
  const dir = ch.delta > 0 ? 'up' : 'down';
  return L(`battle.log.stat.${dir}${suffix}`, { name, stat });
}
