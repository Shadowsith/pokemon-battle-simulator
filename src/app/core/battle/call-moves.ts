import { MOVE_LIBRARY, type Move } from '../models/move.model';
import { MOVE_DEX } from './move-dex';

/**
 * Moves that call or copy other moves: Metronome (random move), Sleep Talk
 * (random own move while asleep) and Mimic (copy the foe's last move).
 */

/** Gen 6 list of moves Metronome can't call. */
const NO_METRONOME = new Set([
  'afteryou', 'assist', 'bestow', 'chatter', 'copycat', 'counter', 'covet', 'destinybond', 'detect', 'endure',
  'feint', 'focuspunch', 'followme', 'freezeshock', 'helpinghand', 'iceburn', 'mefirst', 'metalburst', 'metronome',
  'mimic', 'mirrorcoat', 'mirrormove', 'naturepower', 'protect', 'quash', 'quickguard', 'ragepowder', 'relicsong',
  'safeguard', 'sketch', 'sleeptalk', 'snatch', 'snore', 'struggle', 'switcheroo', 'thief', 'transform', 'trick',
  'wideguard',
]);

/** Moves Mimic can't copy. */
const NO_MIMIC = new Set(['chatter', 'metronome', 'mimic', 'sketch', 'struggle', 'transform']);

/** Every move Metronome may call (Gen 1-6, in the move library). */
export function metronomePool(): Move[] {
  return MOVE_LIBRARY.filter((m) => {
    const d = MOVE_DEX.moves.get(m.showdownId);
    return !!d?.exists && d.gen <= 6 && !NO_METRONOME.has(m.showdownId);
  });
}

/** A random Metronome pick (`roll` is 0..1). */
export function pickMetronome(roll: number): Move | null {
  const pool = metronomePool();
  return pool.length ? pool[Math.min(pool.length - 1, Math.floor(roll * pool.length))] : null;
}

/** Sleep Talk's pick among the user's other moves (no charge moves or call moves). */
export function pickSleepTalk(moves: Move[], roll: number): Move | null {
  const usable = moves.filter((m) => !MOVE_DEX.moves.get(m.showdownId)?.flags?.['nosleeptalk']);
  return usable.length ? usable[Math.min(usable.length - 1, Math.floor(roll * usable.length))] : null;
}

/** Moves Copycat can't copy (the dex's `failcopycat` flag). */
export function canCopycat(showdownId: string | undefined): boolean {
  if (!showdownId || showdownId === 'copycat') return false;
  const d = MOVE_DEX.moves.get(showdownId);
  return !!d?.exists && !d.flags?.['failcopycat'];
}

/** Can Mirror Move repeat this move (the dex's `mirror` flag)? */
export function canMirror(showdownId: string | undefined): boolean {
  return !!showdownId && showdownId !== 'mirrormove' && !!MOVE_DEX.moves.get(showdownId)?.flags?.['mirror'];
}

const NO_ME_FIRST = new Set(['chatter', 'counter', 'covet', 'focuspunch', 'mefirst', 'metalburst', 'mirrorcoat', 'struggle', 'thief']);

/** Me First steals a damaging move that isn't on its ban list. */
export function canMeFirst(showdownId: string | undefined): boolean {
  if (!showdownId || NO_ME_FIRST.has(showdownId)) return false;
  const d = MOVE_DEX.moves.get(showdownId);
  return !!d?.exists && d.category !== 'Status';
}

/** Power boost of a move stolen by Me First. */
export const ME_FIRST_BOOST = 1.5;

/** Can Mimic copy the move with this id? */
export function canMimic(showdownId: string | undefined): boolean {
  return !!showdownId && !NO_MIMIC.has(showdownId) && !!MOVE_DEX.moves.get(showdownId)?.exists;
}

/** PP of a Mimic-copied move. */
export const MIMIC_PP = 5;
