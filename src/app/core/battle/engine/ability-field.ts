import type { Move } from '../../models/move.model';
import type { AbilityVolatile, BattlePokemon, Boosts, StatKey } from '../../models/pokemon.model';
import { MOVE_DEX } from '../move-dex';
import { Slot, livingAlly, livingFoes, livingSlots, slotKey } from '../battle-format';
import { L, LogLine, abilityRef, itemRef, joinLines, monRef, moveRef } from '../log-line';
import { WeatherKind } from '../weather';
import { isGrounded } from '../side-conditions';
import {
  ANNOUNCED_ON_ENTRY,
  INTIMIDATE_IMMUNE,
  SLOW_START_TURNS,
  WEATHER_SUPPRESSORS,
  dropRetort,
  entryAbility,
  guardedStats,
} from '../ability-effects';
import { abilityFlag } from '../abilities/ability-core';
import { statChangeMessage } from './battle-messages';
import { applyTransform, isTransformed } from './move-effects';
import type { BattleState } from './battle-state';
import type { BattlePresenter } from './presenter';
import type { StatChange, StatChangeService } from '../../services/stat-change.service';
import type { DamageCalcService } from '../../services/damage-calc.service';

/**
 * The field side of the abilities (Gen 8, `docs/abilities.md`): what the
 * battle engine asks the abilities on entry and exit, for trapping and PP,
 * and the weather the rules see (Air Lock / Cloud Nine). Split out of
 * battle-engine.ts; the end-of-turn passes are in ability-residuals.ts.
 */

/** The weather as the rules see it: none while an Air Lock / Cloud Nine Pokémon is active. */
export function effectiveWeather(s: BattleState): WeatherKind | null {
  const kind = s.weather()?.kind ?? null;
  if (!kind) return null;
  for (const side of ['player', 'opponent'] as const) {
    for (const slot of livingSlots(side, s.field())) {
      if (WEATHER_SUPPRESSORS.has(s.monAt(slot)?.ability ?? '')) return null;
    }
  }
  return kind;
}

/** The ability of `slot`'s living partner (doubles), or null. */
export function allyAbilityOf(s: BattleState, slot: Slot): string | null {
  const ally = livingAlly(slot, s.field());
  return ally ? (s.monAt(ally)?.ability ?? null) : null;
}

/** Fairy Aura / Dark Aura / Aura Break on any active Pokémon. */
export function fieldAuras(s: BattleState): { fairy: boolean; dark: boolean; broken: boolean } {
  const all = [...livingSlots('player', s.field()), ...livingSlots('opponent', s.field())].map((x) => s.monAt(x)?.ability);
  return { fairy: all.includes('fairyaura'), dark: all.includes('darkaura'), broken: all.includes('aurabreak') };
}

/** Merge a patch into the Pokémon's per-stay ability state. */
export function patchAbilityState(s: BattleState, slot: Slot, patch: Partial<AbilityVolatile>): void {
  const mon = s.monAt(slot);
  if (mon) s.patchSlot(slot, { abilityState: { ...mon.abilityState, ...patch } });
}

/**
 * Shadow Tag (not against another Shadow Tag; Ghost types escape, Gen 6+),
 * Arena Trap (grounded foes) and Magnet Pull (Steel foes) keep the Pokémon
 * in `slot` from switching out.
 */
export function abilityTrapped(s: BattleState, slot: Slot): boolean {
  const mon = s.monAt(slot);
  if (!mon) return false;
  const types = mon.types.map((t) => t.toLowerCase());
  if (types.includes('ghost')) return false;
  return livingFoes(slot, s.field()).some((foe) => {
    switch (s.monAt(foe)?.ability) {
      case 'shadowtag':
        return mon.ability !== 'shadowtag';
      case 'arenatrap':
        return isGrounded(mon) && !s.fx.magnetRise[slotKey(slot)];
      case 'magnetpull':
        return types.includes('steel');
      default:
        return false;
    }
  });
}

/** PP a move costs: 2 when it is aimed at a foe with Pressure (Gen 8), else 1. */
export function ppCost(s: BattleState, slot: Slot, move: Move, target: Slot | null): number {
  const md = MOVE_DEX.moves.get(move.showdownId);
  const aimed = md?.target ?? 'normal';
  if (aimed === 'self' || aimed === 'allySide' || aimed === 'allies' || aimed === 'adjacentAlly') return 1;
  const foes = target && target.side !== slot.side ? [target] : livingFoes(slot, s.field());
  return foes.some((f) => s.monAt(f)?.ability === 'pressure') ? 2 : 1;
}

/** Context the entry abilities need from the engine. */
export interface AbilityEntryDeps {
  s: BattleState;
  presenter: BattlePresenter;
  statChange: StatChangeService;
  damageCalc: DamageCalcService;
}

/** Show `slot`'s ability (it just did something) and log `line`. */
async function announce(d: AbilityEntryDeps, slot: Slot, line: LogLine, wait = 850): Promise<void> {
  d.s.patchSlot(slot, { abilityRevealed: true });
  d.s.log.set(line);
  await d.presenter.wait(wait);
}

/**
 * Change `slot`'s stages because of a foe's move or ability, with the
 * target's ability rules: Clear Body & co. keep drops off, Contrary / Simple
 * reshape the change, Defiant / Competitive answer a drop. Returns the lines.
 */
export function foeStageChange(s: BattleState, statChange: StatChangeService, slot: Slot, delta: Partial<Boosts>): LogLine[] {
  const mon = s.monAt(slot);
  if (!mon) return [];
  const lines: LogLine[] = [];
  const guard = guardedStats(mon, allyAbilityOf(s, slot));
  const kept: Partial<Boosts> = {};
  let blocked = false;
  for (const [k, v] of Object.entries(delta) as [StatKey, number][]) {
    const drop = (mon.ability === 'contrary' ? -v : v) < 0;
    if (drop && guard && (guard === 'all' || guard.has(k))) blocked = true;
    else kept[k] = v;
  }
  if (blocked) {
    s.patchSlot(slot, { abilityRevealed: true });
    lines.push(L('battle.log.ability.statGuard', { name: monRef(mon), ability: abilityRef(mon.ability!) }));
  }
  if (!Object.keys(kept).length) return lines;
  const res = statChange.apply(mon.boosts, kept, mon.ability);
  s.patchSlot(slot, { boosts: res.boosts });
  for (const ch of res.changes) lines.push(statChangeMessage(monRef(mon), ch));
  lines.push(...retortLines(s, statChange, slot, res.changes));
  return lines;
}

/** Defiant / Competitive: +2 after a foe lowered one of the holder's stats. */
export function retortLines(s: BattleState, statChange: StatChangeService, slot: Slot, changes: StatChange[]): LogLine[] {
  const mon = s.monAt(slot);
  const stat = mon ? dropRetort(mon) : null;
  if (!mon || !stat || mon.currentHp <= 0 || !changes.some((c) => c.delta < 0 && !c.capped)) return [];
  const res = statChange.apply(mon.boosts, { [stat]: 2 }, mon.ability);
  s.patchSlot(slot, { boosts: res.boosts, abilityRevealed: true });
  return [
    L('battle.log.ability.trigger', { name: monRef(mon), ability: abilityRef(mon.ability!) }),
    ...res.changes.map((ch) => statChangeMessage(monRef(mon), ch)),
  ];
}

/** The per-stay ability state a Pokémon starts with as it enters. */
export function freshAbilityState(s: BattleState, mon: BattlePokemon): AbilityVolatile {
  const state: AbilityVolatile = { heldOnEntry: !!mon.item, enteredTurn: s.turnCount };
  if (mon.ability === 'slowstart') state.slowStart = SLOW_START_TURNS;
  if (mon.abilityState?.baseAbility) state.baseAbility = mon.abilityState.baseAbility;
  return state;
}

/**
 * The entering Pokémon's ability fires (Gen 8): weather setters, Intimidate
 * (Inner Focus & co. ignore it, Rattled speeds up, Defiant answers), Download,
 * Trace, Imposter, Frisk, Anticipation, Forewarn and the passive abilities
 * that announce themselves (Pressure, Mold Breaker, Unnerve, Air Lock …).
 */
export async function runEntryAbilities(d: AbilityEntryDeps, slot: Slot): Promise<void> {
  const { s, presenter } = d;
  let mon = s.monAt(slot);
  if (!mon?.ability || mon.currentHp <= 0) return;
  // Trace copies a foe's ability (not the untraceable ones) and then fires it.
  if (mon.ability === 'trace') {
    const foes = livingFoes(slot, s.field()).filter((f) => !abilityFlag(s.monAt(f)?.ability, 'notrace'));
    const pick = foes.length ? foes[Math.floor(s.rng() * foes.length)] : null;
    const foe = pick ? s.monAt(pick) : null;
    if (foe?.ability) {
      s.patchSlot(slot, { ability: foe.ability, abilityState: { ...mon.abilityState, baseAbility: 'trace' } });
      await announce(d, slot, L('battle.log.ability.trace', { name: monRef(mon), target: monRef(foe), ability: abilityRef(foe.ability) }));
      s.patchSlot(pick!, { abilityRevealed: true });
      mon = s.monAt(slot)!;
    }
  }
  const name = monRef(mon);
  const ability = abilityRef(mon.ability!);
  const entry = entryAbility(mon);
  if (entry?.weather && s.weather()?.kind !== entry.weather) {
    s.setWeather(entry.weather);
    await announce(d, slot, L('battle.log.ability.weather', { name, ability, weather: L(`battle.weatherName.${entry.weather}`) }), 800);
  }
  if (entry?.statDrop) {
    s.patchSlot(slot, { abilityRevealed: true });
    for (const foe of livingFoes(slot, s.field())) {
      const fm = s.monAt(foe);
      if (!fm) continue;
      if (s.substituteOf(foe) > 0) continue; // a Substitute keeps Intimidate off
      if (INTIMIDATE_IMMUNE.has(fm.ability ?? '')) {
        s.patchSlot(foe, { abilityRevealed: true });
        await announce(d, slot, L('battle.log.ability.statGuard', { name: monRef(fm), ability: abilityRef(fm.ability!) }));
        continue;
      }
      const lines = foeStageChange(s, d.statChange, foe, { [entry.statDrop.stat]: entry.statDrop.delta });
      s.log.set(L('battle.log.ability.statDrop', { name, ability, stat: L(`stat.${entry.statDrop.stat}`), target: monRef(fm) }));
      await presenter.wait(850);
      for (const line of lines.slice(1)) {
        s.log.set(line);
        await presenter.wait(800);
      }
      // Rattled (Gen 8): Intimidate makes it faster.
      if (s.monAt(foe)?.ability === 'rattled') {
        const after = foeStageChange(s, d.statChange, foe, { spe: 1 });
        await announce(d, foe, joinLines(L('battle.log.ability.trigger', { name: monRef(fm), ability: abilityRef('rattled') }), ...after)!);
      }
    }
  }
  switch (mon.ability) {
    case 'download':
      await download(d, slot);
      break;
    case 'imposter':
      await imposter(d, slot);
      break;
    case 'frisk':
      for (const foe of livingFoes(slot, s.field())) {
        const fm = s.monAt(foe);
        if (!fm?.item) continue;
        s.patchSlot(foe, { itemRevealed: true });
        await announce(d, slot, L('battle.log.ability.frisk', { name, target: monRef(fm), item: itemRef(fm.item) }));
      }
      break;
    case 'anticipation':
      if (anticipates(d, slot)) await announce(d, slot, L('battle.log.ability.anticipation', { name }));
      break;
    case 'forewarn': {
      const warned = forewarnMove(d, slot);
      if (warned) await announce(d, slot, L('battle.log.ability.forewarn', { name, target: monRef(warned.mon), move: moveRef(warned.move) }));
      break;
    }
    default: {
      const key = ANNOUNCED_ON_ENTRY[mon.ability!];
      if (key) await announce(d, slot, L(key, { name, ability }));
    }
  }
}

/** Download: +1 Attack when the foes' Defense is lower than their Sp. Def, else +1 Sp. Atk. */
async function download(d: AbilityEntryDeps, slot: Slot): Promise<void> {
  const { s } = d;
  let def = 0;
  let spd = 0;
  for (const foe of livingFoes(slot, s.field())) {
    const fm = s.monAt(foe)!;
    def += d.damageCalc.battleStat(fm, 'def') * stage(fm.boosts.def);
    spd += d.damageCalc.battleStat(fm, 'spd') * stage(fm.boosts.spd);
  }
  if (!def && !spd) return;
  const mon = s.monAt(slot)!;
  const res = d.statChange.apply(mon.boosts, def < spd ? { atk: 1 } : { spa: 1 }, mon.ability);
  s.patchSlot(slot, { boosts: res.boosts });
  await announce(d, slot, joinLines(
    L('battle.log.ability.trigger', { name: monRef(mon), ability: abilityRef('download') }),
    ...res.changes.map((ch) => statChangeMessage(monRef(mon), ch)),
  )!);
}

const stage = (b: number) => (b >= 0 ? (2 + b) / 2 : 2 / (2 - b));

/** Imposter: the Pokémon transforms into the foe facing it as it enters. */
async function imposter(d: AbilityEntryDeps, slot: Slot): Promise<void> {
  const { s } = d;
  const foes = livingFoes(slot, s.field());
  const target = foes.find((f) => f.pos === slot.pos) ?? foes[0];
  const tm = target ? s.monAt(target) : null;
  if (!target || !tm || isTransformed(tm) || s.substituteOf(target) > 0) return;
  const line = applyTransform(s, slot, target);
  await announce(d, slot, joinLines(L('battle.log.ability.trigger', { name: monRef(s.monAt(slot)!), ability: abilityRef('imposter') }), line)!);
}

/** Anticipation: a foe knows a super-effective move or a one-hit KO move. */
function anticipates(d: AbilityEntryDeps, slot: Slot): boolean {
  const { s } = d;
  const mon = s.monAt(slot)!;
  return livingFoes(slot, s.field()).some((foe) =>
    s.movesFor(foe.side, s.partyIdxAt(foe)).some((m) => {
      const md = MOVE_DEX.moves.get(m.showdownId);
      if (!md?.exists || md.category === 'Status') return false;
      return !!md.ohko || d.damageCalc.effectiveness(m, mon) > 1;
    }),
  );
}

/** Forewarn: the foes' strongest move (OHKO moves count 150, fixed-damage ones 80, like the games). */
function forewarnMove(d: AbilityEntryDeps, slot: Slot): { mon: BattlePokemon; move: Move } | null {
  const { s } = d;
  let best: { mon: BattlePokemon; move: Move; power: number } | null = null;
  for (const foe of livingFoes(slot, s.field())) {
    const fm = s.monAt(foe)!;
    for (const m of s.movesFor(foe.side, s.partyIdxAt(foe))) {
      const md = MOVE_DEX.moves.get(m.showdownId);
      if (!md?.exists) continue;
      const power = md.ohko ? 150 : md.basePower || (md.category === 'Status' ? 1 : 80);
      if (!best || power > best.power) best = { mon: fm, move: m, power };
    }
  }
  return best;
}

/** Regenerator (⅓ max HP) and Natural Cure (status) as the Pokémon leaves the field alive. */
export function abilityOnSwitchOut(s: BattleState, slot: Slot): void {
  const mon = s.monAt(slot);
  if (!mon || mon.currentHp <= 0) return;
  if (mon.ability === 'regenerator' && mon.currentHp < mon.maxHp) {
    s.patchSlot(slot, { currentHp: Math.min(mon.maxHp, mon.currentHp + Math.floor(mon.maxHp / 3)) });
  }
  if (mon.ability === 'naturalcure' && mon.status.major) {
    s.patchSlot(slot, { status: { ...s.monAt(slot)!.status, major: null, sleepTurns: 0, toxicTurns: 0 } });
  }
}
