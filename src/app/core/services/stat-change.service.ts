import { Injectable } from '@angular/core';
import { MOVE_DEX as MOVEDEX } from '../battle/move-dex';
import { Boosts, StatKey } from '../models/pokemon.model';
import { Move } from '../models/move.model';
import { Rng } from '../battle/engine/rng';
import { abilityStageDelta } from '../battle/abilities/turn-abilities';

/** How a hit's secondaries roll (Sheer Force / Shield Dust drop them, Serene Grace doubles the chance). */
export interface SecondaryRules {
  none?: boolean;
  chanceMult?: number;
}

const STAT_KEYS: StatKey[] = ['atk', 'def', 'spa', 'spd', 'spe', 'accuracy', 'evasion'];

export interface StatChange {
  stat: StatKey;
  /** Requested delta (may be clamped). */
  delta: number;
  /** True when the stat was already at ±6 and nothing changed. */
  capped: boolean;
}

/** Multiplier a stat stage applies to Atk / Def / SpA / SpD / Spe. */
export function stageMultiplier(stage: number): number {
  return stage >= 0 ? (2 + stage) / 2 : 2 / (2 - stage);
}

/**
 * Multiplier a combined accuracy/evasion stage applies to a move's hit chance.
 * Accuracy/evasion use a 3-based table (±6 → 3× … ⅓×), unlike the 2-based table
 * for the offensive/defensive stats.
 */
export function accuracyStageMultiplier(stage: number): number {
  const s = Math.max(-6, Math.min(6, stage));
  return s >= 0 ? (3 + s) / 3 : 3 / (3 - s);
}

/**
 * Resolves the stat-stage changes a move causes (Swords Dance, Agility, Growl,
 * Leer, Overheat's own drop, Crunch's chance to lower Defense, …), reading
 * @pkmn/sim move data. Pure - the battle page applies the deltas.
 */
@Injectable({ providedIn: 'root' })
export class StatChangeService {
  /** Deltas the move applies, split by recipient. Rolls any secondary chances. */
  resolve(
    move: Move,
    targetTypes: string[],
    dealtDamage: number,
    rng: Rng = Math.random,
    secondary: SecondaryRules = {},
  ): { toUser: Partial<Boosts>; toTarget: Partial<Boosts> } {
    const md = MOVEDEX.moves.get(move.showdownId);
    const toUser: Partial<Boosts> = {};
    const toTarget: Partial<Boosts> = {};
    if (!md?.exists) return { toUser, toTarget };

    const selfTargeted =
      md.target === 'self' || md.target === 'allies' || md.target === 'allySide' || md.target === 'adjacentAlly';
    const isStatus = md.category === 'Status';
    const connected = isStatus || dealtDamage > 0;
    // A status move that whiffs on a type-immune target (Growl on a Ghost) does nothing.
    const hitsTarget = connected && (!isStatus || !!MOVEDEX.getImmunity(md.type, targetTypes));

    if (md.boosts) {
      if (selfTargeted) merge(toUser, md.boosts);
      else if (hitsTarget) merge(toTarget, md.boosts);
    }

    // Self-drawback (Overheat, Draco Meteor, Superpower…) or chance-based self
    // boost (Diamond Storm's 50 % +2 Def). No roll when no chance is attached,
    // so the rng sequence stays unchanged for unconditional drops.
    if (md.self?.boosts && connected && (md.self.chance == null || roll(md.self.chance, rng)))
      merge(toUser, md.self.boosts);

    // Chance-based secondary effects on a damaging hit. @pkmn's dex serves a
    // single secondary both as `secondary` and (duplicated) in `secondaries`,
    // and every Gen 8 secondary carries exactly one kind of effect (a boost,
    // a status or a volatile like flinch - verified against the dex). Only
    // the secondaries this service actually applies (stat changes) are rolled
    // here, one draw each, exactly like @pkmn/sim's one roll per secondary;
    // status-only and flinch-only secondaries draw nothing (their rolls live
    // in StatusService / the flinch path), so a Body Slam hit spends one
    // secondary draw in total, not two.
    if (dealtDamage > 0 && !secondary.none) {
      const secs = md.secondaries ?? (md.secondary ? [md.secondary] : []);
      for (const sec of secs) {
        if (!sec.boosts && !sec.self?.boosts) continue; // not ours to roll
        if (!roll(Math.min(100, (sec.chance ?? 100) * (secondary.chanceMult ?? 1)), rng)) continue;
        if (sec.boosts) merge(toTarget, sec.boosts);
        if (sec.self?.boosts) merge(toUser, sec.self.boosts);
      }
    }

    return { toUser, toTarget };
  }

  /**
   * Clamp deltas onto a stat-stage record; report what actually changed.
   * `ability` is the holder's: Contrary inverts each change, Simple doubles it.
   */
  apply(current: Boosts, delta: Partial<Boosts>, ability?: string | null): { boosts: Boosts; changes: StatChange[] } {
    const boosts: Boosts = { ...current };
    const changes: StatChange[] = [];
    for (const stat of STAT_KEYS) {
      const d = delta[stat] ? abilityStageDelta(ability, delta[stat]!) : 0;
      if (!d) continue;
      const before = boosts[stat];
      const after = Math.max(-6, Math.min(6, before + d));
      boosts[stat] = after;
      changes.push({ stat, delta: d, capped: after === before });
    }
    return { boosts, changes };
  }
}

function merge(acc: Partial<Boosts>, add: Partial<Record<string, number>>): void {
  for (const key of Object.keys(add)) {
    const k = key as StatKey;
    acc[k] = (acc[k] ?? 0) + (add[key] ?? 0);
  }
}

const roll = (chance: number, rng: Rng): boolean => rng() * 100 < chance;
