import { Slot, livingAlly, livingFoes } from '../battle-format';
import { L, abilityRef, itemRef, joinLines, monRef } from '../log-line';
import { MOODY_STATS } from '../ability-effects';
import { statChangeMessage } from './battle-messages';
import { effectiveWeather, patchAbilityState } from './ability-field';
import type { StatChangeService } from '../../services/stat-change.service';
import type { ResidualPasses } from './volatile-residuals';

/**
 * The end-of-turn ability passes (Gen 8 Residual order): the status cures
 * Shed Skin, Hydration and Healer (order 5, sub-order 3) and the late ones
 * at order 28 - Speed Boost, Moody, Harvest, Bad Dreams and Slow Start's
 * countdown. Weather abilities (Rain Dish, Dry Skin, Solar Power …) run in
 * the weather pass, Poison Heal in the status pass.
 */

/** Shed Skin (30 %), Hydration (rain) and Healer (30 %, the partner) cure a major status. */
export async function abilityCurePass(p: ResidualPasses): Promise<void> {
  const { s, presenter } = p;
  const weather = effectiveWeather(s);
  for (const slot of p.order()) {
    const mon = s.monAt(slot);
    if (!mon || mon.currentHp <= 0) continue;
    let cured: Slot | null = null;
    if (mon.status.major && mon.ability === 'shedskin' && s.rng() < 0.3) cured = slot;
    else if (mon.status.major && mon.ability === 'hydration' && weather === 'rain') cured = slot;
    else if (mon.ability === 'healer') {
      const ally = livingAlly(slot, s.field());
      if (ally && s.monAt(ally)!.status.major && s.rng() < 0.3) cured = ally;
    }
    if (!cured) continue;
    const target = s.monAt(cured)!;
    s.patchSlot(cured, { status: { ...target.status, major: null, sleepTurns: 0, toxicTurns: 0 } });
    s.patchSlot(slot, { abilityRevealed: true });
    s.log.set(L('battle.log.ability.cure', { name: monRef(target), ability: abilityRef(mon.ability!), user: monRef(mon) }));
    await presenter.wait(800);
  }
}

/** Speed Boost, Moody, Harvest, Bad Dreams and Slow Start's countdown (order 28). */
export async function abilityEndPass(p: ResidualPasses, statChange: StatChangeService): Promise<void> {
  const { s, presenter, resolver } = p;
  const touched: Slot[] = [];
  for (const slot of p.order()) {
    const mon = s.monAt(slot);
    if (!mon?.ability || mon.currentHp <= 0) continue;
    const name = monRef(mon);
    const ability = abilityRef(mon.ability);
    const boost = async (delta: Partial<Record<string, number>>) => {
      const res = statChange.apply(mon.boosts, delta, mon.ability);
      if (!res.changes.some((c) => !c.capped)) return;
      s.patchSlot(slot, { boosts: res.boosts, abilityRevealed: true });
      s.log.set(joinLines(L('battle.log.ability.trigger', { name, ability }), ...res.changes.map((ch) => statChangeMessage(name, ch))));
      await presenter.wait(850);
    };
    switch (mon.ability) {
      case 'speedboost':
        // Not on the turn it came in (it had no full turn on the field yet).
        if ((mon.abilityState?.enteredTurn ?? -1) < s.turnCount) await boost({ spe: 1 });
        break;
      case 'moody': {
        const up = MOODY_STATS.filter((k) => mon.boosts[k] < 6);
        const raise = up.length ? up[Math.floor(s.rng() * up.length)] : null;
        const down = MOODY_STATS.filter((k) => k !== raise && mon.boosts[k] > -6);
        const lower = down.length ? down[Math.floor(s.rng() * down.length)] : null;
        await boost({ ...(raise ? { [raise]: 2 } : {}), ...(lower ? { [lower]: -1 } : {}) });
        break;
      }
      case 'harvest': {
        const eaten = s.fx.lastConsumed[s.streakKey(slot)];
        if (mon.item || !eaten?.endsWith('berry')) break;
        if (effectiveWeather(s) !== 'sun' && s.rng() >= 0.5) break;
        s.patchSlot(slot, { item: eaten, itemRevealed: true, abilityRevealed: true });
        delete s.fx.lastConsumed[s.streakKey(slot)];
        s.log.set(L('battle.log.ability.harvest', { name, item: itemRef(eaten) }));
        await presenter.wait(850);
        touched.push(slot);
        break;
      }
      case 'baddreams':
        for (const foe of livingFoes(slot, s.field())) {
          const fm = s.monAt(foe)!;
          if (fm.status.major !== 'slp' || fm.ability === 'magicguard') continue;
          s.applyHp(foe, -Math.max(1, Math.floor(fm.maxHp / 8)));
          s.patchSlot(slot, { abilityRevealed: true });
          s.log.set(L('battle.log.ability.badDreams', { name: monRef(fm) }));
          await presenter.wait(800);
          touched.push(foe);
        }
        break;
      case 'slowstart': {
        const left = mon.abilityState?.slowStart ?? 0;
        if (left <= 0) break;
        patchAbilityState(s, slot, { slowStart: left - 1 });
        if (left === 1) {
          s.log.set(L('battle.log.ability.slowStartEnd', { name }));
          await presenter.wait(800);
        }
        break;
      }
    }
  }
  await resolver.runBerryChecks(touched);
}
