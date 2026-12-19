import {
  Side,
  Slot,
  slotKey,
} from '../battle-format';
import { L, abilityRef, monRef } from '../log-line';
import { StatusService } from '../../services/status.service';
import { curseDamage } from '../curse';
import { weatherChipDamage, weatherChipImmune } from '../weather';
import { grassyTerrainHeal } from '../field-effects';
import { isGrounded } from '../side-conditions';
import { leechSeedDamage, perishCountOf } from '../volatiles';
import { abilityResidual, noIndirectDamage, weatherChipAbilityImmune } from '../ability-effects';
import { effectiveWeather } from './ability-field';
import { residualItem } from '../item-effects';
import { healBlocked, itemView } from './field-move-effects';
import { bindDamage } from '../binding';
import { BattleState } from './battle-state';
import { BattlePresenter } from './presenter';
import { MoveResolver } from './resolver/move-resolver';

/**
 * The end-of-turn passes, in @pkmn/sim's Gen 8 Residual event order
 * (`docs/battle-logic-check.md` §5.6): the weather upkeep with its chip
 * damage and weather abilities (order 1), Grassy Terrain's heal (5, sub-order
 * 2), Leftovers / Black Sludge (5, sub-order 4), Leech Seed (8), poison /
 * toxic (9), burn (10), a Ghost's Curse (12), the Taunt countdown (15), the
 * Perish Song count (24) - the screens / Tailwind / Trick Room / terrain
 * countdowns at order 26/27 live in field-countdown.ts. Split out of
 * battle-engine.ts to keep that file under 1000 lines.
 *
 * Within one pass the Pokémon go in (Trick Room-inverted) Speed order, like
 * the sim's `speedSort` over the residual handlers; `order()` hands that
 * order out. Each pass re-checks `currentHp <= 0`, so nothing runs for a
 * Pokémon that fainted earlier in the end-of-turn phase.
 */
export interface ResidualPasses {
  readonly s: BattleState;
  readonly presenter: BattlePresenter;
  readonly resolver: MoveResolver;
  /** The living slots in the current end-of-turn order. */
  order(): Slot[];
}

/** The weather upkeep: chip damage, the weather abilities, the weather's own countdown. */
export async function weatherPass(p: ResidualPasses): Promise<void> {
  const { s, presenter, resolver } = p;
  const weather = effectiveWeather(s);
  const touched: Slot[] = [];
  for (const slot of p.order()) {
    const mon = s.monAt(slot);
    if (!mon || mon.currentHp <= 0) continue;
    if ((weather === 'sand' || weather === 'hail') && !weatherChipImmune(weather, mon.types) && !weatherChipAbilityImmune(mon, weather)) {
      s.applyHp(slot, -weatherChipDamage(weather, mon.maxHp));
      s.log.set(
        L(weather === 'sand' ? 'battle.log.weather.sandChip' : 'battle.log.weather.hailChip', {
          name: monRef(mon),
        }),
      );
      await presenter.wait(800);
      touched.push(slot);
    }
    const ability = abilityResidual(mon, weather);
    if (ability && mon.ability && !(ability.delta < 0 && noIndirectDamage(mon))) {
      s.applyHp(slot, ability.delta);
      s.patchSlot(slot, { abilityRevealed: true });
      s.log.set(
        L(`battle.log.ability.${ability.kind}`, { name: monRef(mon), ability: abilityRef(mon.ability) }),
      );
      await presenter.wait(800);
      touched.push(slot);
    }
  }
  await resolver.runBerryChecks(touched);
  const endedWeather = s.tickWeather();
  if (endedWeather) {
    s.log.set(L(`battle.log.weather.end.${endedWeather}`));
    await presenter.wait(800);
  }
}

/** Grassy Terrain restores 1/16 max HP to every grounded, reachable Pokémon (order 5.2). */
export async function grassyHealPass(p: ResidualPasses): Promise<void> {
  const { s, presenter, resolver } = p;
  if (s.terrain()?.kind !== 'grassyterrain') return;
  const touched: Slot[] = [];
  for (const slot of p.order()) {
    const mon = s.monAt(slot);
    if (!mon || mon.currentHp <= 0 || !isGrounded(mon) || mon.currentHp >= mon.maxHp) continue;
    const heal = grassyTerrainHeal(mon, !!s.chargeOf(slot)?.semiInvuln);
    if (heal <= 0) continue;
    s.applyHp(slot, heal);
    s.log.set(
      L('battle.log.terrain.grassyHeal', {
        name: monRef(mon),
        terrain: L('battle.terrainName.grassyterrain'),
      }),
    );
    await presenter.wait(800);
    touched.push(slot);
  }
  await resolver.runBerryChecks(touched);
}

/** Leftovers heal and Black Sludge hurts (order 5.4 in the reference). */
export async function itemPass(p: ResidualPasses): Promise<void> {
  const { s, presenter, resolver } = p;
  const touched: Slot[] = [];
  for (const slot of p.order()) {
    const mon = s.monAt(slot);
    if (!mon || mon.currentHp <= 0) continue;
    const item = residualItem(itemView(s, slot)); // Magic Room / Embargo silence it
    if (!item || (item.delta > 0 && healBlocked(s, slot))) continue;
    s.applyHp(slot, item.delta);
    s.patchSlot(slot, { itemRevealed: true });
    s.log.set(item.message);
    await presenter.wait(800);
    touched.push(slot);
  }
  await resolver.runBerryChecks(touched);
}

/**
 * Leech Seed (order 8): the seeded Pokémon loses 1/8 of its max HP, and the
 * Pokémon standing at the seeder's position - not the seeder itself - absorbs
 * it. An empty or fainted position heals nobody (the sim's `getAtSlot` check).
 */
export async function leechSeedPass(p: ResidualPasses): Promise<void> {
  const { s, presenter, resolver } = p;
  const touched: Slot[] = [];
  for (const slot of p.order()) {
    const mon = s.monAt(slot);
    if (!mon || mon.currentHp <= 0) continue;
    const seederKey = s.seededBy(slot);
    if (!seederKey || noIndirectDamage(mon)) continue; // Magic Guard: no drain at all
    // The seeder heals what was actually drained (an overkill target leaves
    // less to leech), like the sim's `damage()` return value.
    const drain = Math.min(leechSeedDamage(mon.maxHp), mon.currentHp);
    s.applyHp(slot, -drain);
    s.log.set(L('battle.log.leechSeed.drain', { name: monRef(s.monAt(slot)!) }));
    await presenter.wait(800);
    const seeder = slotFromKey(seederKey);
    if (seeder) {
      const healed = s.monAt(seeder)!;
      if (s.alive(seeder) && healed.currentHp < healed.maxHp) {
        s.applyHp(seeder, drain);
        s.log.set(L('battle.log.leechSeed.heal', { name: monRef(healed) }));
        await presenter.wait(700);
      }
    }
    touched.push(slot);
  }
  await resolver.runBerryChecks(touched);
}

/** Partial traps (Fire Spin, Wrap …): 1/8 max HP (1/6 with the trapper's Binding Band) per turn, released after the last tick or when the trapper left. */
export async function bindPass(p: ResidualPasses): Promise<void> {
  const { s, presenter, resolver } = p;
  const touched: Slot[] = [];
  for (const slot of p.order()) {
    const key = slotKey(slot);
    const left = s.bindTurns[key];
    if (left === undefined) continue;
    const mon = s.monAt(slot);
    if (!mon || mon.currentHp <= 0 || !s.isTrapped(slot)) {
      delete s.bindTurns[key];
      continue;
    }
    const trapper = s.trappers()[key];
    const band = !!trapper && s.teamOf(trapper.side)[trapper.partyIdx]?.item === 'bindingband';
    if (!noIndirectDamage(mon)) s.applyHp(slot, -bindDamage(mon.maxHp, band));
    s.log.set(L('battle.log.bind.hurt', { name: monRef(mon) }));
    await presenter.wait(800);
    touched.push(slot);
    if (left <= 1 && s.monAt(slot)!.currentHp > 0) {
      s.releaseBind(slot);
      s.log.set(L('battle.log.bind.free', { name: monRef(mon) }));
      await presenter.wait(600);
    } else s.bindTurns[key] = left - 1;
  }
  await resolver.runBerryChecks(touched);
}

/** End-of-turn poison / toxic (order 9) and burn (10) damage. */
export async function statusPass(p: ResidualPasses, status: StatusService): Promise<void> {
  const { s, presenter, resolver } = p;
  const touched: Slot[] = [];
  for (const major of ['psn-tox', 'brn'] as const) {
    for (const slot of p.order()) {
      const mon = s.monAt(slot);
      if (!mon || mon.currentHp <= 0 || !mon.status.major) continue;
      const is = mon.status.major === 'brn' ? 'brn' : 'psn-tox';
      if (is !== major) continue;
      const r = status.residual(mon);
      s.patchSlot(slot, { status: r.status });
      // Poison Heal: poison restores ⅛ instead of hurting.
      if (is === 'psn-tox' && mon.ability === 'poisonheal') {
        if (mon.currentHp < mon.maxHp) {
          s.applyHp(slot, Math.max(1, Math.floor(mon.maxHp / 8)));
          s.patchSlot(slot, { abilityRevealed: true });
          s.log.set(L('battle.log.ability.heal', { name: monRef(mon), ability: abilityRef('poisonheal') }));
          await presenter.wait(800);
        }
        continue;
      }
      if (noIndirectDamage(mon)) continue; // Magic Guard
      // Heatproof halves the burn damage.
      if (is === 'brn' && mon.ability === 'heatproof') r.damage = Math.max(1, Math.floor(r.damage / 2));
      if (r.damage > 0) {
        s.applyHp(slot, -r.damage);
        if (r.message) s.log.set(r.message);
        await presenter.wait(800);
        touched.push(slot);
      }
    }
  }
  await resolver.runBerryChecks(touched);
}

/** A Ghost's Curse drains ¼ max HP (order 12). */
export async function cursePass(p: ResidualPasses): Promise<void> {
  const { s, presenter, resolver } = p;
  const touched: Slot[] = [];
  for (const slot of p.order()) {
    const mon = s.monAt(slot);
    if (!mon || mon.currentHp <= 0 || !s.cursed.has(slotKey(slot)) || !s.alive(slot) || noIndirectDamage(mon)) continue;
    s.applyHp(slot, -curseDamage(mon));
    s.log.set(L('battle.log.cursed', { name: monRef(mon) }));
    await presenter.wait(800);
    touched.push(slot);
  }
  await resolver.runBerryChecks(touched);
}

/**
 * The Taunt countdown (order 15): every taunted Pokémon loses one of its
 * turns; the ones whose Taunt just ended get their log line.
 */
export async function tauntPass(p: ResidualPasses): Promise<void> {
  const { s, presenter } = p;
  for (const slot of s.tickTaunts()) {
    const mon = s.monAt(slot);
    if (!mon || mon.currentHp <= 0) continue;
    s.log.set(L('battle.log.taunt.end', { name: monRef(mon) }));
    await presenter.wait(800);
  }
}

/**
 * The Perish Song count (order 24): every counting Pokémon shows its count
 * (`perish3`, `perish2`, `perish1` at the ends of the first three turns,
 * like the reference); the one whose count just ran out goes down at
 * `perish0`. The faint itself plays through `settleFaints`.
 */
export async function perishPass(
  p: ResidualPasses,
  settleFaints: () => Promise<void>,
): Promise<void> {
  const { s, presenter } = p;
  for (const slot of p.order()) {
    const mon = s.monAt(slot);
    if (!mon || mon.currentHp <= 0) continue;
    const count = s.tickPerish(slot);
    if (count === null) continue;
    if (count > 0) {
      s.log.set(
        L('battle.log.perishSong.count', { name: monRef(s.monAt(slot)!), count: perishCountOf(count) }),
      );
      await presenter.wait(800);
    } else {
      s.clearPerish(slot);
      s.log.set(L('battle.log.perishSong.faint', { name: monRef(s.monAt(slot)!) }));
      s.applyHp(slot, -s.monAt(slot)!.currentHp);
      await presenter.wait(700);
      await settleFaints();
    }
  }
}

/** The slot a residual map key ("p0", "o1") points at, or null for a malformed key. */
function slotFromKey(key: string): Slot | null {
  if (!/^[po][01]$/.test(key)) return null;
  const side: Side = key[0] === 'p' ? 'player' : 'opponent';
  return { side, pos: Number(key[1]) as 0 | 1 };
}
