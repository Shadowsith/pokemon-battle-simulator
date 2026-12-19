import { effectiveWeather } from '../ability-field';
import { Move } from '../../../models/move.model';
import { Boosts, StatKey } from '../../../models/pokemon.model';
import { Slot, livingFoes, slotKey } from '../../battle-format';
import { L, LogLine, monRef, moveRef } from '../../log-line';
import { statChangeMessage } from '../battle-messages';
import { ExoticMoveResolver } from './exotic-moves';

/** Stats an Acupressure can raise (Gen 8: the seven stages). */
const ACUPRESSURE_STATS: StatKey[] = ['atk', 'def', 'spa', 'spd', 'spe', 'accuracy', 'evasion'];

/** Stages the swap moves trade (Heart Swap: all of them). */
const SWAP_STATS: Record<string, StatKey[]> = {
  heartswap: ACUPRESSURE_STATS,
  powerswap: ['atk', 'spa'],
  guardswap: ['def', 'spd'],
};

/** Raw stats the split moves average. */
const SPLIT_STATS: Record<string, ('atk' | 'def' | 'spa' | 'spd')[]> = {
  powersplit: ['atk', 'spa'],
  guardsplit: ['def', 'spd'],
};

/** Self moves played as a whole by {@link StatMoveResolver}. */
const SELF_STAT_MOVES = new Set([
  'acupressure',
  'growth',
  'charge',
  'autotomize',
  'minimize',
  'defensecurl',
  'powertrick',
  'refresh',
]);

/**
 * Moves that work on stat stages or raw stats (Gen 8 rules,
 * `docs/exotic-moves.md`): Acupressure, Growth (sun: +2), Charge, Autotomize,
 * Minimize, Defense Curl, Power Trick and Refresh on the user; Psych Up,
 * Heart / Power / Guard Swap, Power / Guard Split and Topsy-Turvy on a
 * target. Also holds {@link playWholeMove}, the frame the higher layers play
 * their whole moves in.
 */
export abstract class StatMoveResolver extends ExoticMoveResolver {
  /**
   * The frame of a move played as a whole (no target resolution): the
   * "uses" line, sound and animation, then `effect`. Its lines are shown one
   * after another; null means the move failed.
   */
  protected async playWholeMove(
    move: Move,
    user: Slot,
    effect: () => LogLine[] | null,
    target?: Slot,
  ): Promise<true> {
    const s = this.state;
    const me = s.monAt(user)!;
    s.log.set(L('battle.log.usesMove', { name: monRef(me), move: moveRef(move) }));
    this.presenter.moveSound(move);
    await this.presenter.playMove(move, user, target ?? livingFoes(user, s.field())[0] ?? user);
    await this.presenter.wait(400);
    const lines = effect();
    if (!lines) {
      s.log.set(L('battle.log.failed'));
      await this.presenter.wait(700);
      return true;
    }
    for (const line of lines.length ? lines : [L('battle.log.noEffect', { move: moveRef(move) })]) {
      s.log.set(line);
      await this.presenter.wait(800);
    }
    return true;
  }

  /** Apply `delta` to the stages of the Pokémon in `slot`; the lines it leaves. */
  protected boostLines(slot: Slot, delta: Partial<Boosts>): LogLine[] {
    const s = this.state;
    const mon = s.monAt(slot)!;
    const res = this.statChange.apply(mon.boosts, delta, mon.ability);
    s.patchSlot(slot, { boosts: res.boosts });
    return res.changes.map((ch) => statChangeMessage(monRef(mon), ch));
  }

  protected override async performExoticMove(move: Move, user: Slot): Promise<boolean> {
    if (!SELF_STAT_MOVES.has(move.showdownId)) return super.performExoticMove(move, user);
    return this.playWholeMove(move, user, () => this.selfStatEffect(move.showdownId, user));
  }

  /** What one of the {@link SELF_STAT_MOVES} does; null when it fails. */
  private selfStatEffect(id: string, user: Slot): LogLine[] | null {
    const s = this.state;
    const me = s.monAt(user)!;
    const key = slotKey(user);
    switch (id) {
      case 'acupressure': {
        // One random stat that can still rise goes up by two stages.
        const open = ACUPRESSURE_STATS.filter((k) => me.boosts[k] < 6);
        if (!open.length) return null;
        return this.boostLines(user, { [open[Math.floor(s.rng() * open.length)]]: 2 });
      }
      case 'growth': {
        // Attack and Sp. Atk +1 each, +2 under harsh sunlight.
        const n = effectiveWeather(s) === 'sun' ? 2 : 1;
        return this.boostLines(user, { atk: n, spa: n });
      }
      case 'charge':
        // The next Electric move (this turn or the next) deals double damage; Sp. Def +1.
        s.fx.charged[key] = s.turnCount + 1;
        return [L('battle.log.fx.charge', { name: monRef(me) }), ...this.boostLines(user, { spd: 1 })];
      case 'autotomize': {
        // Speed +2; when the Speed rose, the user sheds 100 kg (Low Kick, Heavy Slam …).
        const before = me.boosts.spe;
        const lines = this.boostLines(user, { spe: 2 });
        if (s.monAt(user)!.boosts.spe > before) {
          s.patchSlot(user, { weightLossKg: (me.weightLossKg ?? 0) + 100 });
          lines.push(L('battle.log.fx.autotomize', { name: monRef(me) }));
        }
        return lines;
      }
      case 'minimize':
        // Evasion +2; Stomp & co. now hit for double damage and never miss.
        s.fx.minimized.add(key);
        return this.boostLines(user, { evasion: 2 });
      case 'defensecurl':
        // Defense +1; Rollout / Ice Ball hit for double power.
        s.fx.curled.add(key);
        return this.boostLines(user, { def: 1 });
      case 'powertrick': {
        // Attack and Defense trade their raw values (again: back).
        const atk = this.damageCalc.battleStat(me, 'atk');
        const def = this.damageCalc.battleStat(me, 'def');
        s.patchSlot(user, { statOverrides: { ...me.statOverrides, atk: def, def: atk } });
        return [L('battle.log.fx.powerTrick', { name: monRef(me) })];
      }
      case 'refresh': {
        // Cures burn, paralysis and poison; fails on anything else.
        const major = me.status.major;
        if (major !== 'brn' && major !== 'par' && major !== 'psn' && major !== 'tox') return null;
        s.patchSlot(user, { status: { ...me.status, major: null, toxicTurns: 0 } });
        return [L('battle.log.fx.refresh', { name: monRef(me) })];
      }
      default:
        return null;
    }
  }

  protected override async targetGateFails(move: Move, user: Slot, t: Slot): Promise<boolean> {
    const tm = this.state.monAt(t)!;
    // Topsy-Turvy fails on a target without any changed stage.
    if (move.showdownId === 'topsyturvy' && Object.values(tm.boosts).every((b) => b === 0)) {
      await this.presenter.wait(500);
      this.state.log.set(L('battle.log.failed'));
      await this.presenter.wait(700);
      return true;
    }
    return super.targetGateFails(move, user, t);
  }

  protected override volatileResultLine(move: Move, user: Slot, t: Slot): LogLine | null | undefined {
    const s = this.state;
    const id = move.showdownId;
    const me = s.monAt(user)!;
    const foe = s.monAt(t)!;
    const names = { name: monRef(me), target: monRef(foe) };
    if (id === 'psychup') {
      // The user copies every stage of the target.
      s.patchSlot(user, { boosts: { ...foe.boosts } });
      return L('battle.log.fx.psychUp', names);
    }
    const swap = SWAP_STATS[id];
    if (swap) {
      const mine = { ...me.boosts };
      const theirs = { ...foe.boosts };
      for (const k of swap) {
        mine[k] = foe.boosts[k];
        theirs[k] = me.boosts[k];
      }
      s.patchSlot(user, { boosts: mine });
      s.patchSlot(t, { boosts: theirs });
      return L(`battle.log.fx.${id === 'heartswap' ? 'heartSwap' : id === 'powerswap' ? 'powerSwap' : 'guardSwap'}`, names);
    }
    const split = SPLIT_STATS[id];
    if (split) {
      // Both take the average of their raw stats until they leave the field.
      const a = { ...me.statOverrides };
      const b = { ...foe.statOverrides };
      for (const k of split) {
        const avg = Math.floor((this.damageCalc.battleStat(me, k) + this.damageCalc.battleStat(foe, k)) / 2);
        a[k] = avg;
        b[k] = avg;
      }
      s.patchSlot(user, { statOverrides: a });
      s.patchSlot(t, { statOverrides: b });
      return L(id === 'powersplit' ? 'battle.log.fx.powerSplit' : 'battle.log.fx.guardSplit', names);
    }
    if (id === 'topsyturvy') {
      const flipped = { ...foe.boosts };
      for (const k of ACUPRESSURE_STATS) flipped[k] = -foe.boosts[k] || 0;
      s.patchSlot(t, { boosts: flipped });
      return L('battle.log.fx.topsyTurvy', { name: monRef(foe) });
    }
    return super.volatileResultLine(move, user, t);
  }
}
