import { Dex } from '@pkmn/sim';
import { MOVE_LIBRARY, Move } from '../../models/move.model';
import type { BattlePokemon } from '../../models/pokemon.model';
import { Slot, SlotPos, positions, slotKey } from '../battle-format';
import { stickyWebOnEntry } from '../side-conditions';
import { terrainBlocksStatus } from '../field-effects';
import { L, LogLine, monRef, moveRef } from '../log-line';
import { StatChangeService } from '../../services/stat-change.service';
import { statChangeMessage } from './battle-messages';
import type { BattleState } from './battle-state';
import type { BattlePresenter } from './presenter';
import type { ResidualPasses } from './volatile-residuals';

/**
 * The rules of the less common moves that outlive the move itself (Gen 8,
 * `docs/exotic-moves.md`): Yawn, Disable, Attract, Nightmare, Wish, Healing
 * Wish / Lunar Dance, Roost, Transform and Sticky Web on entry. The state
 * sits in {@link BattleState.fx}; this file holds the helpers the resolver,
 * the end-of-turn phase and the switch-in code call. No Angular, no DOM.
 */

/** Disable lasts 4 turns (Gen 5+), counting the turn it landed. */
export const DISABLE_TURNS = 4;
/** Yawn: the target falls asleep at the end of the next turn (2 end-of-turn ticks). */
export const YAWN_TICKS = 2;
/** Wish heals at the end of the next turn (2 end-of-turn ticks). */
export const WISH_TICKS = 2;
/** PP of each move Transform copies (Gen 5+). */
export const TRANSFORM_PP = 5;

/** Whether Disable can take `lastMove`: the target must have used a move, and Struggle can't be disabled. */
export function canDisable(lastMove: string | undefined): boolean {
  return !!lastMove && lastMove !== 'struggle';
}

let genders: Map<number, string> | null = null;

/** A species' fixed gender ('M', 'F', 'N' = genderless), '' when it can be either. */
export function fixedGender(dexId: number): string {
  if (!genders) {
    genders = new Map();
    for (const sp of Dex.species.all()) {
      if (sp.num > 0 && !sp.forme && !genders.has(sp.num)) genders.set(sp.num, sp.gender ?? '');
    }
  }
  return genders.get(dexId) ?? '';
}

/**
 * Attract fails when either Pokémon is genderless or both have the same
 * fixed gender. Gender is not modelled for species that can be either, so
 * Attract works there (documented deviation, `docs/exotic-moves.md`).
 */
export function attractFails(user: Pick<BattlePokemon, 'dexId'>, target: Pick<BattlePokemon, 'dexId'>): boolean {
  const a = fixedGender(user.dexId);
  const b = fixedGender(target.dexId);
  return a === 'N' || b === 'N' || (!!a && a === b);
}

export function isTransformed(mon: Pick<BattlePokemon, 'transformedInto'>): boolean {
  return !!mon.transformedInto;
}

/** Roost: the types the user keeps this turn - Flying is dropped, a pure Flying type becomes Normal (Gen 5+). */
export function roostTypes(types: string[]): string[] {
  const rest = types.filter((t) => t.toLowerCase() !== 'flying');
  return rest.length ? rest : ['normal'];
}

/** Roost: the user lands - its Flying type is gone until the end of the turn. */
export function startRoost(s: BattleState, slot: Slot): void {
  const mon = s.monAt(slot);
  if (!mon || !mon.types.some((t) => t.toLowerCase() === 'flying')) return;
  s.fx.roosted.add(slotKey(slot));
  s.fx.roostTypes[slotKey(slot)] = mon.types;
  s.patchSlot(slot, { baseTypes: mon.baseTypes ?? mon.types, types: roostTypes(mon.types) });
}

/** The end of Roost: the types from before it landed come back (Soak, Transform … included). */
function endRoost(s: BattleState, slot: Slot): void {
  const key = slotKey(slot);
  if (!s.fx.roosted.has(key)) return;
  s.fx.roosted.delete(key);
  const before = s.fx.roostTypes[key];
  delete s.fx.roostTypes[key];
  if (before && s.monAt(slot)) s.patchSlot(slot, { types: before });
}

/**
 * Change the types of the Pokémon in `slot` for as long as it stays on the
 * field (Soak, Trick-or-Treat, Forest's Curse, Reflect Type); its own types
 * are kept in `baseTypes` and come back when it leaves.
 */
export function setBattleTypes(s: BattleState, slot: Slot, types: string[]): void {
  const mon = s.monAt(slot);
  if (!mon) return;
  s.patchSlot(slot, { baseTypes: mon.baseTypes ?? mon.types, types });
}

/**
 * Transform (Gen 5+): the user copies the target's species stats and nature
 * (not its HP), types, stat stages, ability and moves (5 PP each) until it
 * leaves the field. The sprite stays the user's own (not modelled).
 */
export function applyTransform(s: BattleState, user: Slot, target: Slot): LogLine {
  const me = s.monAt(user)!;
  const foe = s.monAt(target)!;
  const idx = s.partyIdxAt(user);
  const key = s.streakKey(user);
  const own = s.movesFor(user.side, idx);
  const copied = s.movesFor(target.side, s.partyIdxAt(target));
  const pp = s.movePp();
  const savedPp: Record<string, number | undefined> = {};
  for (const m of copied) {
    const k = s.ppKey(user.side, idx, m.showdownId);
    savedPp[k] = pp[k];
  }
  s.fx.transformed[key] = {
    moves: own,
    ability: me.ability,
    types: [...foe.types],
    pp: savedPp,
  };
  s.patchSlot(user, {
    transformedInto: foe.transformedInto ?? { dexId: foe.dexId, nature: foe.nature },
    baseTypes: me.baseTypes ?? me.types,
    types: [...foe.types],
    boosts: { ...foe.boosts },
    ability: foe.ability,
  });
  setMoves(s, user.side, idx, copied);
  s.movePp.update((m) => {
    const next = { ...m };
    for (const mv of copied) next[s.ppKey(user.side, idx, mv.showdownId)] = TRANSFORM_PP;
    return next;
  });
  return L('battle.log.fx.transform', { name: monRef(me), target: monRef(foe) });
}

/** Replace a party member's moveset (Transform and its undo). */
function setMoves(s: BattleState, side: 'player' | 'opponent', idx: number, moves: Move[]): void {
  const set = (all: Move[][]) => all.map((ms, i) => (i === idx ? moves : ms));
  if (side === 'player') s.playerMovesets.update(set);
  else s.opponentMovesets.update(set);
}

/** Undo Transform when the Pokémon leaves the field: its own moves, PP, ability and types return. */
function endTransform(s: BattleState, slot: Slot): void {
  const key = s.streakKey(slot);
  const saved = s.fx.transformed[key];
  if (!saved) return;
  delete s.fx.transformed[key];
  const idx = s.partyIdxAt(slot);
  const mon = s.monAt(slot);
  setMoves(s, slot.side, idx, saved.moves);
  s.movePp.update((m) => {
    const next = { ...m };
    for (const [k, v] of Object.entries(saved.pp)) {
      if (v === undefined) delete next[k];
      else next[k] = v;
    }
    return next;
  });
  if (mon) {
    s.patchSlot(slot, {
      transformedInto: undefined,
      ability: saved.ability,
      types: mon.baseTypes ?? mon.types,
      baseTypes: undefined,
    });
  }
}

/**
 * The Pokémon in `slot` leaves the field (switch, drag, faint) or the
 * battle ends: Roost and Transform are undone and its volatiles end; any
 * Pokémon infatuated with it is free again.
 */
export function endMoveEffects(s: BattleState, slot: Slot): void {
  const idx = s.partyIdxAt(slot);
  if (idx < 0) return;
  endRoost(s, slot);
  endTransform(s, slot);
  const mon = s.monAt(slot);
  if (mon && (mon.baseTypes || mon.statOverrides || mon.weightLossKg)) {
    s.patchSlot(slot, {
      types: mon.baseTypes ?? mon.types,
      baseTypes: undefined,
      statOverrides: undefined,
      weightLossKg: undefined,
    });
  }
  // The per-stay ability state ends; Trace / Mummy give the own ability back.
  const now = s.monAt(slot);
  if (now?.abilityState && Object.keys(now.abilityState).length) {
    const base = now.abilityState.baseAbility;
    s.patchSlot(slot, { ...(base ? { ability: base } : {}), abilityState: {} });
  }
  s.fx.clearSlot(slotKey(slot));
  s.fx.releaseAttractionsTo(slot.side, idx);
}

/** The Move entry of a library move id (for log lines). */
function libraryMove(id: string): Move | undefined {
  return MOVE_LIBRARY.find((m) => m.showdownId === id);
}

/**
 * Effects that greet a Pokémon entering `slot`: a Healing Wish / Lunar Dance
 * waiting for the position restores it fully (Lunar Dance also its PP), and
 * Sticky Web on its side lowers a grounded entrant's Speed by one stage.
 */
export async function entryMoveEffects(
  s: BattleState,
  presenter: BattlePresenter,
  statChange: StatChangeService,
  slot: Slot,
): Promise<void> {
  const key = slotKey(slot);
  const wish = s.fx.healingWishes[key];
  const mon = s.monAt(slot);
  if (!mon || mon.currentHp <= 0) return;
  if (wish && (mon.currentHp < mon.maxHp || mon.status.major)) {
    delete s.fx.healingWishes[key];
    s.patchSlot(slot, {
      currentHp: mon.maxHp,
      status: { ...mon.status, major: null, sleepTurns: 0, toxicTurns: 0 },
    });
    if (wish === 'lunardance' && s.ppSides[slot.side]) {
      const idx = s.partyIdxAt(slot);
      s.movePp.update((m) => {
        const next = { ...m };
        for (const mv of s.movesFor(slot.side, idx)) delete next[s.ppKey(slot.side, idx, mv.showdownId)];
        return next;
      });
    }
    const move = libraryMove(wish);
    s.log.set(L('battle.log.fx.healingWish', { name: monRef(mon), move: move ? moveRef(move) : wish }));
    await presenter.wait(850);
  }
  const now = s.monAt(slot)!;
  if (stickyWebOnEntry(s.conditionsOf(slot.side), now)) {
    const res = statChange.apply(now.boosts, { spe: -1 }, now.ability);
    s.patchSlot(slot, { boosts: res.boosts });
    s.log.set(L('battle.log.hazard.stickyWeb', { name: monRef(now) }));
    await presenter.wait(750);
    for (const ch of res.changes) {
      s.log.set(statChangeMessage(monRef(now), ch));
      await presenter.wait(750);
    }
  }
}

/** Slot of a "p0" / "o1" key. */
function slotOf(key: string): Slot {
  return { side: key.startsWith('p') ? 'player' : 'opponent', pos: Number(key.slice(1)) as SlotPos };
}

/**
 * Wish (residual order 4, after Future Sight): a wish made last turn comes
 * true - whoever stands in the position now heals by half of the wisher's
 * max HP.
 */
export async function wishPass(p: ResidualPasses): Promise<void> {
  const { s, presenter } = p;
  for (const [key, wish] of Object.entries(s.fx.wishes)) {
    if (wish.turns > 1) {
      s.fx.wishes[key] = { ...wish, turns: wish.turns - 1 };
      continue;
    }
    delete s.fx.wishes[key];
    const slot = slotOf(key);
    const mon = s.monAt(slot);
    if (!mon || mon.currentHp <= 0) continue;
    s.log.set(L('battle.log.fx.wish.come', { name: monRef(mon) }));
    if (mon.currentHp < mon.maxHp) s.applyHp(slot, wish.heal);
    await presenter.wait(850);
  }
}

/** Nightmare (residual order 11): a sleeping Pokémon with a nightmare loses ¼ of its max HP. */
export async function nightmarePass(p: ResidualPasses): Promise<void> {
  const { s, presenter, resolver } = p;
  const touched: Slot[] = [];
  for (const slot of p.order()) {
    const key = slotKey(slot);
    if (!s.fx.nightmare.has(key)) continue;
    const mon = s.monAt(slot);
    if (!mon || mon.currentHp <= 0) continue;
    if (mon.status.major !== 'slp') {
      s.fx.nightmare.delete(key);
      continue;
    }
    if (mon.ability === 'magicguard') continue;
    s.applyHp(slot, -Math.max(1, Math.floor(mon.maxHp / 4)));
    s.log.set(L('battle.log.fx.nightmare.hurt', { name: monRef(mon) }));
    await presenter.wait(800);
    touched.push(slot);
  }
  await resolver.runBerryChecks(touched);
}

/**
 * The late countdowns (Disable at residual order 17, Yawn at 23) and the
 * end of Roost: a disabled move is free again after its last turn, a drowsy
 * Pokémon falls asleep (1-3 turns) unless it got a status in the meantime
 * or the terrain keeps it awake.
 */
export async function moveCountdownPass(p: ResidualPasses): Promise<void> {
  const { s, presenter } = p;
  for (const slot of p.order()) {
    const key = slotKey(slot);
    const mon = s.monAt(slot);
    if (!mon || mon.currentHp <= 0) continue;
    const disabled = s.fx.disabled[key];
    if (disabled) {
      if (disabled.turns > 1) s.fx.disabled[key] = { ...disabled, turns: disabled.turns - 1 };
      else {
        delete s.fx.disabled[key];
        s.log.set(L('battle.log.fx.disable.end', { name: monRef(mon) }));
        await presenter.wait(750);
      }
    }
  }
  for (const slot of p.order()) {
    const key = slotKey(slot);
    const ticks = s.fx.yawn[key];
    if (ticks === undefined) continue;
    const mon = s.monAt(slot);
    if (!mon || mon.currentHp <= 0) {
      delete s.fx.yawn[key];
      continue;
    }
    if (ticks > 1) {
      s.fx.yawn[key] = ticks - 1;
      continue;
    }
    delete s.fx.yawn[key];
    const blocked =
      !!mon.status.major ||
      s.uproarActive() ||
      terrainBlocksStatus(s.terrain()?.kind ?? null, mon, 'slp', !!s.chargeOf(slot)?.semiInvuln);
    if (blocked) continue;
    // Sleep lasts 1-3 turns (Gen 5+), drawn like StatusService.applyInfliction.
    s.patchSlot(slot, { status: { ...mon.status, major: 'slp', sleepTurns: 2 + Math.floor(s.rng() * 3) } });
    s.log.set(L('battle.log.status.inflict.slp', { name: monRef(mon) }));
    await presenter.wait(800);
  }
  for (const pos of positions(s.format())) {
    for (const side of ['player', 'opponent'] as const) endRoost(s, { side, pos });
  }
}
