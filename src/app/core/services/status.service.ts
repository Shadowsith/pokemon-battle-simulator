import { Injectable } from '@angular/core';
import { MOVE_DEX as MOVEDEX } from '../battle/move-dex';
import { L, LogLine, LogRef, joinLines, monRef } from '../battle/log-line';
import { BattlePokemon, MajorStatus, StatusState } from '../models/pokemon.model';
import { Move } from '../models/move.model';
import { Rng } from '../battle/engine/rng';
import { TerrainKind, terrainBlocksStatus } from '../battle/field-effects';

/** What the field carries when a status is inflicted (terrains, Gen 8). */
export interface StatusField {
  /** An Uproar is going on: nobody can fall asleep. */
  uproar?: boolean;
  /** The terrain on the field, or null. */
  terrain?: TerrainKind | null;
  /**
   * The target is semi-invulnerable right now (mid Fly / Dig / …): the sim's
   * terrain handlers skip such a target, so the terrain does not block it.
   */
  targetSemiInvuln?: boolean;
}


export type Inflicted = MajorStatus | 'confusion';

export interface PreMove {
  canAct: boolean;
  /** New status state to write back (sleep decremented, thaw roll, snap-out). */
  status: StatusState;
  /** Message to show when a status fires (prevents the move, thaws, wakes …). */
  message: LogLine | null;
  /** The Pokémon hit itself in its confusion - its action is over. */
  confusionSelfHit: boolean;
}

const rollPct = (chance: number, rng: Rng): boolean => rng() * 100 < chance;
const chip = (maxHp: number, num: number, den: number): number =>
  Math.max(1, Math.floor((maxHp * num) / den));

function secondaries(md: ReturnType<typeof MOVEDEX.moves.get>) {
  // @pkmn's dex serves a single secondary both as `secondary` and
  // (duplicated) in `secondaries` (Body Slam, Thunderbolt, Scald …), so
  // iterating both would roll the same effect twice - same rule as
  // StatChangeService.resolve.
  return md.secondaries ?? (md.secondary ? [md.secondary] : []);
}

/**
 * Gen 8 status-condition rules, as pure decisions the battle page applies:
 * sleep / freeze / paralysis / confusion gating before a move, status
 * infliction from moves (with type immunities), and end-of-turn burn / poison
 * / toxic damage. Burned physical attackers deal half; burn chips 1/16 max HP,
 * confusion self-hits 33 %, and paralysis halves Speed (see DamageCalcService) -
 * all Gen 7+ / Gen 8 values. Move DATA (types, effect chances) comes from the
 * shared Gen 8 move dex ({@link MOVE_DEX}) — Fairy-typed moves resolve like
 * the rest of the app.
 */
@Injectable({ providedIn: 'root' })
export class StatusService {
  /** Effects that fire before `mon` moves. */
  resolvePreMove(mon: BattlePokemon, rng: Rng = Math.random): PreMove {
    const s: StatusState = { ...mon.status };
    let message: LogLine | null = null;

    if (s.major === 'frz') {
      if (rollPct(20, rng)) {
        s.major = null;
        message = L('battle.log.status.thawed', { name: monRef(mon) });
      } else {
        return {
          canAct: false,
          status: s,
          message: L('battle.log.status.frozen', { name: monRef(mon) }),
          confusionSelfHit: false,
        };
      }
    }

    if (s.major === 'slp') {
      s.sleepTurns -= 1;
      if (s.sleepTurns <= 0) {
        s.major = null;
        s.sleepTurns = 0;
        message = joinLines(message, L('battle.log.status.wokeUp', { name: monRef(mon) })); // Gen 5: wakes and still moves this turn
      } else {
        return {
          canAct: false,
          status: s,
          message: joinLines(message, L('battle.log.status.sleeping', { name: monRef(mon) })),
          confusionSelfHit: false,
        };
      }
    }

    if (s.confusionTurns > 0) {
      s.confusionTurns -= 1;
      if (s.confusionTurns === 0) {
        message = joinLines(message, L('battle.log.status.notConfused', { name: monRef(mon) }));
      } else if (rollPct(33, rng)) {
        // Gen 7+: 33 % self-hit chance (was 50 % up to Gen 6).
        return {
          canAct: false,
          status: s,
          message: joinLines(
            message,
            L('battle.log.status.confusedSelfHit', { name: monRef(mon) }),
          ),
          confusionSelfHit: true,
        };
      }
    }

    if (s.major === 'par' && rollPct(25, rng)) {
      return {
        canAct: false,
        status: s,
        message: joinLines(message, L('battle.log.status.paralyzed', { name: monRef(mon) })),
        confusionSelfHit: false,
      };
    }

    return { canAct: true, status: s, message, confusionSelfHit: false };
  }

  /** What status (if any) `move` inflicts on `target` this time. Rolls RNG. */
  rollInfliction(
    move: Move,
    target: BattlePokemon,
    damageDealt: number,
    rng: Rng = Math.random,
    field?: StatusField,
  ): Inflicted | null {
    const md = MOVEDEX.moves.get(move.showdownId);
    if (!md?.exists) return null;
    // Terrains (Gen 8): Electric Terrain keeps a grounded target awake, Misty
    // Terrain shields a grounded target from every status and confusion - but
    // neither reaches a semi-invulnerable target (mid Fly / Dig / …). The
    // block costs no RNG draw.
    const terrain = field?.terrain ?? null;
    const semiInvuln = field?.targetSemiInvuln ?? false;
    const secs = secondaries(md);
    if (
      (md.volatileStatus === 'confusion' || secs.some((s) => s.volatileStatus === 'confusion')) &&
      terrainBlocksStatus(terrain, target, 'confusion', semiInvuln)
    )
      return null;
    const pendingStatus = (md.status ?? secs.find((s) => !!s.status)?.status) as MajorStatus | undefined;
    if (pendingStatus && terrainBlocksStatus(terrain, target, pendingStatus, semiInvuln)) return null;
    if (pendingStatus === 'slp' && field?.uproar) return null;
    const isStatusMove = md.category === 'Status';
    const connected = isStatusMove || damageDealt > 0;
    if (!connected) return null;

    // A status move that is type-immune (Thunder Wave vs Ground, Glare vs
    // Ghost, Toxic vs Steel) does nothing.
    if (isStatusMove && !MOVEDEX.getImmunity(md.type, target.types)) return null;

    // Confusion (volatile) - can stack with a major status.
    const confChance =
      md.volatileStatus === 'confusion'
        ? 100
        : (secondaries(md).find((s) => s.volatileStatus === 'confusion')?.chance ?? 0);
    if (confChance && target.status.confusionTurns === 0 && rollPct(confChance, rng)) {
      return 'confusion';
    }

    // Major status - from `move.status` or a secondary effect.
    let statusId = md.status as MajorStatus | undefined;
    let chance = statusId ? 100 : 0;
    if (!statusId) {
      const sec = secondaries(md).find((s) => !!s.status);
      if (sec) {
        statusId = sec.status as MajorStatus;
        chance = sec.chance ?? 100;
      }
    }
    if (!statusId) return null;
    if (target.status.major) return null; // only one major status at a time
    if (!rollPct(chance, rng)) return null;

    const immunityKey = statusId === 'tox' ? 'psn' : statusId;
    if (!MOVEDEX.getImmunity(immunityKey, target.types)) return null; // Fire/brn, Ice/frz, Poison·Steel/psn
    return statusId;
  }

  /** The status a thrown item (Fling) inflicts on `target`, or null when it already has one or its type is immune. */
  flingInfliction(target: BattlePokemon, status: 'brn' | 'par' | 'psn' | 'tox'): Inflicted | null {
    if (target.status.major) return null;
    return MOVEDEX.getImmunity(status === 'tox' ? 'psn' : status, target.types) ? status : null;
  }

  /** The StatusState to write onto a target that was just inflicted. */
  applyInfliction(target: BattlePokemon, inflicted: Inflicted, rng: Rng = Math.random): StatusState {
    const s: StatusState = { ...target.status };
    if (inflicted === 'confusion') {
      s.confusionTurns = 2 + Math.floor(rng() * 4); // 2-5 turns
      return s;
    }
    s.major = inflicted;
    // sleepTurns counts down once per turn; the Pokémon misses (sleepTurns - 1)
    // turns, i.e. 1-3, then wakes and moves.
    if (inflicted === 'slp') s.sleepTurns = 2 + Math.floor(rng() * 3);
    if (inflicted === 'tox') s.toxicTurns = 1;
    return s;
  }

  inflictionMessage(name: LogRef, inflicted: Inflicted): LogLine {
    return L(`battle.log.status.inflict.${inflicted}`, { name });
  }

  /** End-of-turn burn / poison / toxic damage. */
  residual(mon: BattlePokemon): { damage: number; status: StatusState; message: LogLine | null } {
    const s: StatusState = { ...mon.status };
    if (mon.currentHp <= 0 || !s.major) return { damage: 0, status: s, message: null };

    if (s.major === 'brn') {
      // Gen 7+: burn chips 1/16 max HP (was 1/8 up to Gen 6).
      return {
        damage: chip(mon.maxHp, 1, 16),
        status: s,
        message: L('battle.log.status.burnHurt', { name: monRef(mon) }),
      };
    }
    if (s.major === 'psn') {
      return {
        damage: chip(mon.maxHp, 1, 8),
        status: s,
        message: L('battle.log.status.poisonHurt', { name: monRef(mon) }),
      };
    }
    if (s.major === 'tox') {
      const damage = chip(mon.maxHp, Math.min(s.toxicTurns, 15), 16);
      s.toxicTurns += 1;
      return {
        damage,
        status: s,
        message: L('battle.log.status.poisonHurt', { name: monRef(mon) }),
      };
    }
    return { damage: 0, status: s, message: null };
  }

  /** A Fire move - or Scald / Steam Eruption (`thawsTarget`) - landing on a frozen Pokémon thaws it. */
  isFireMove(move: Move): boolean {
    const md = MOVEDEX.moves.get(move.showdownId);
    return md?.type === 'Fire' || !!md?.thawsTarget;
  }

  /**
   * The flinch chance (0-100) of a move's secondary effect, Gen 8 data.
   * Reads the deduplicated secondary list ({@link secondaries}) for
   * `volatileStatus: 'flinch'`. Returns 0 for moves without a flinch secondary.
   */
  flinchChance(move: Move): number {
    const md = MOVEDEX.moves.get(move.showdownId);
    if (!md?.exists) return 0;
    const secs = secondaries(md);
    const flinch = secs.find((s) => s.volatileStatus === 'flinch');
    return flinch?.chance ?? 0;
  }
}

