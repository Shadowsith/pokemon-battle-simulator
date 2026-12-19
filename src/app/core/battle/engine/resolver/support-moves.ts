import { effectiveWeather } from '../ability-field';
import { Move } from '../../../models/move.model';
import {
  PROTECT_MOVES,
  SIDE_GUARD_MOVES,
  Side,
  Slot,
  livingAlly,
  livingFoes,
  livingSlots,
  otherSide,
  protectSuccessChance,
  slotKey,
} from '../../battle-format';
import { TEAM_CURE_MOVES, cureTeamStatus } from '../../heal-bell';
import { moveSetsWeather } from '../../weather';
import { moveSetsHazard, moveSetsScreen } from '../../side-conditions';
import {
  isTailwindMove,
  isTrickRoomMove,
  moveSetsTerrain,
  terrainBlocksStatus,
} from '../../field-effects';
import { statChangeMessage } from '../battle-messages';
import { startRoost } from '../move-effects';
import { L, LogLine, joinLines, monRef, moveRef } from '../../log-line';
import { SpecialMoveResolver } from './special-moves';

/** The label of a side's team, as the log lines tell it (host's view). */
function teamLine(side: Side): LogLine {
  return L(side === 'player' ? 'battle.log.teamPlayer' : 'battle.log.teamOpponent');
}


/** Protection / support moves and moves that only affect the user or the field. */
export class SupportMoveResolver extends SpecialMoveResolver {
  protected async performSupportMove(move: Move, user: Slot, streakKey: string): Promise<void> {
    const s = this.state;
    const id = move.showdownId;
    const name = monRef(s.monAt(user)!);
    s.log.set(L('battle.log.usesMove', { name, move: moveRef(move) }));
    this.presenter.moveSound(move);

    const fail = async () => {
      await this.presenter.wait(500);
      s.log.set(L('battle.log.failed'));
      await this.presenter.wait(700);
    };

    if (PROTECT_MOVES.has(id)) {
      const streak = s.protectStreak[streakKey] ?? 0;
      if (s.rng() >= protectSuccessChance(streak)) {
        s.protectStreak[streakKey] = 0;
        return fail();
      }
      s.protectStreak[streakKey] = streak + 1;
      s.protectedSlots.set(slotKey(user), id);
      await this.presenter.protect(move, user, livingFoes(user, s.field())[0] ?? user);
      s.log.set(L('battle.log.protectSelf', { name }));
      await this.presenter.wait(700);
      return;
    }

    if (SIDE_GUARD_MOVES.has(id)) {
      const wide = id === 'wideguard';
      if (wide) s.sideGuards[user.side].wide = true;
      else s.sideGuards[user.side].quick = true;
      await this.presenter.guard(move, livingSlots(user.side, s.field()));
      const team = L(
        user.side === 'player' ? 'battle.log.teamPlayer' : 'battle.log.teamOpponent',
      );
      s.log.set(L('battle.log.protectTeam', { move: moveRef(move), team }));
      await this.presenter.wait(700);
      return;
    }

    if (id === 'helpinghand') {
      const ally = livingAlly(user, s.field());
      if (!ally || s.moved.has(slotKey(ally))) return fail();
      s.helpingHand.add(slotKey(ally));
      await this.presenter.playMove(move, user, ally);
      s.log.set(L('battle.log.helpingHand', { name, ally: monRef(s.monAt(ally)!) }));
      await this.presenter.wait(700);
      return;
    }

    // Follow Me / Rage Powder: only meaningful with a partner to shield.
    if (!s.isDoubles()) return fail();
    s.redirector[user.side] = { slot: user, kind: id === 'ragepowder' ? 'ragepowder' : 'followme' };
    await this.presenter.playMove(move, user, user);
    s.log.set(L('battle.log.followMe', { name }));
    await this.presenter.wait(700);
  }

  /**
   * Rain Dance / Sunny Day / Sandstorm / Hail: set the field's weather for
   * 5 turns (counting this one), replacing any other weather. Fails when the
   * same weather is already active (Gen 8).
   */
  protected async performWeatherMove(move: Move, user: Slot): Promise<void> {
    const s = this.state;
    const kind = moveSetsWeather(move)!;
    const name = monRef(s.monAt(user)!);
    s.log.set(L('battle.log.usesMove', { name, move: moveRef(move) }));
    this.presenter.moveSound(move);
    const foe = livingFoes(user, s.field())[0] ?? user;
    await this.presenter.playMove(move, user, foe);
    if (s.weather()?.kind === kind) {
      s.log.set(L('battle.log.failed'));
      await this.presenter.wait(700);
      return;
    }
    s.setWeather(kind);
    s.log.set(L(`battle.log.weather.start.${kind}`));
    await this.presenter.wait(800);
  }

  /** Moves that only affect the user or the field (Swords Dance, Recover, Rest, Spikes …). */

  protected async performSelfMove(
    move: Move,
    user: Slot,
    phase: 'release' | undefined,
  ): Promise<void> {
    const s = this.state;
    const me = () => s.monAt(user)!;
    s.log.set(L('battle.log.usesMove', { name: monRef(me()), move: moveRef(move) }));
    this.presenter.moveSound(move);
    const foe = livingFoes(user, s.field())[0] ?? user;
    await this.presenter.playMove(move, user, foe, phase);

    // Perish Song (Gen 8, a sound heard across the field): every Pokémon on
    // the field that is not counting yet gets the counter 3; the count ticks
    // at the end of each turn and the Pokémon faints at 0. With nobody left
    // to sing to, the move fails.
    if (move.showdownId === 'perishsong') {
      const all = [...livingSlots(user.side, s.field()), ...livingFoes(user, s.field())];
      const fresh = all.filter((slot) => s.perishOf(slot) <= 0);
      await this.presenter.wait(500);
      if (!fresh.length) {
        s.log.set(L('battle.log.failed'));
        await this.presenter.wait(700);
        return;
      }
      for (const slot of fresh) s.startPerish(slot);
      s.log.set(L('battle.log.perishSong.start'));
      await this.presenter.wait(800);
      return;
    }

    // Entry hazards (Spikes, Toxic Spikes, Stealth Rock) land on the foe's
    // side; each fails when it is already at its cap (3 / 2 / 1).
    const hazard = moveSetsHazard(move);
    if (hazard) {
      const laid = s.addHazard(otherSide(user.side), hazard);
      await this.presenter.wait(500);
      s.log.set(laid ? L(`battle.log.hazard.set.${hazard}`) : L('battle.log.failed'));
      await this.presenter.wait(700);
      return;
    }

    // Reflect / Light Screen shield the user's side for 5 turns (Gen 8);
    // the same screen twice fails. (Light Clay is not a modelled item.)
    const screen = moveSetsScreen(move);
    if (screen) {
      const up = s.setScreen(user.side, screen);
      await this.presenter.wait(500);
      s.log.set(
        up
          ? L('battle.log.screen.start', {
              screen: L(`battle.screenName.${screen}`),
              team: teamLine(user.side),
            })
          : L('battle.log.failed'),
      );
      await this.presenter.wait(700);
      return;
    }

    // Electric / Grassy / Misty Terrain (Gen 8): 5 turns counting this one.
    // The same terrain again fails; a different terrain replaces the old one.
    const terrain = moveSetsTerrain(move);
    if (terrain) {
      const up = s.terrain()?.kind !== terrain;
      if (up) s.setTerrain(terrain);
      await this.presenter.wait(500);
      s.log.set(up ? L('battle.log.terrain.start', { terrain: L(`battle.terrainName.${terrain}`) }) : L('battle.log.failed'));
      await this.presenter.wait(700);
      return;
    }

    // Tailwind (Gen 8): 4 turns counting this one, doubling the user's side's
    // Speed; fails while the side's own Tailwind still blows.
    if (isTailwindMove(move)) {
      const up = s.tailwind()[user.side] <= 0;
      if (up) s.setTailwind(user.side);
      await this.presenter.wait(500);
      s.log.set(up ? L('battle.log.tailwind.start', { team: teamLine(user.side) }) : L('battle.log.failed'));
      await this.presenter.wait(700);
      return;
    }

    // Trick Room (Gen 8): 5 turns counting this one, reversing the Speed
    // order within each priority bracket. Using it again ends it.
    if (isTrickRoomMove(move)) {
      const ends = !!s.trickRoom();
      if (ends) s.clearTrickRoom();
      else s.setTrickRoom();
      await this.presenter.wait(500);
      s.log.set(L(ends ? 'battle.log.trickRoom.end' : 'battle.log.trickRoom.start'));
      await this.presenter.wait(700);
      return;
    }

    // Stockpile: up to 3 layers, each raising Defense and Sp. Def by one stage.
    if (move.showdownId === 'stockpile') {
      const key = slotKey(user);
      const layers = s.stockpile[key]?.layers ?? 0;
      await this.presenter.wait(500);
      if (layers >= 3) {
        s.log.set(L('battle.log.failed'));
        await this.presenter.wait(700);
        return;
      }
      const before = me().boosts;
      const res = this.statChange.apply(before, { def: 1, spd: 1 });
      s.patchSlot(user, { boosts: res.boosts });
      const prev = s.stockpile[key] ?? { layers: 0, def: 0, spd: 0 };
      s.stockpile[key] = {
        layers: layers + 1,
        def: prev.def + (res.boosts.def - before.def),
        spd: prev.spd + (res.boosts.spd - before.spd),
      };
      s.log.set(L('battle.log.stockpile', { name: monRef(me()), layers: layers + 1 }));
      await this.presenter.wait(800);
      for (const ch of res.changes) {
        s.log.set(statChangeMessage(monRef(me()), ch));
        await this.presenter.wait(800);
      }
      return;
    }

    // Swallow: heals 1/4, 1/2 or all of the max HP for 1, 2 or 3 layers and drops them.
    if (move.showdownId === 'swallow') {
      const layers = s.stockpile[slotKey(user)]?.layers ?? 0;
      await this.presenter.wait(500);
      if (layers <= 0) {
        s.log.set(L('battle.log.failed'));
        await this.presenter.wait(700);
        return;
      }
      const heal = Math.min(me().maxHp - me().currentHp, Math.floor((me().maxHp * [0.25, 0.5, 1][layers - 1])));
      if (heal > 0) s.applyHp(user, heal);
      s.log.set(L('battle.log.selfHeal', { name: monRef(me()) }));
      await this.presenter.wait(800);
      const end = this.releaseStockpile(user);
      if (end) {
        s.log.set(end);
        await this.presenter.wait(800);
      }
      return;
    }

    const recovery = this.damageCalc.calculateRecovery(move, me(), 0, effectiveWeather(s));
    // Electric Terrain keeps a grounded Pokémon from falling asleep, so Rest
    // fails on it entirely - no sleep, no heal (@pkmn/sim Gen 8).
    if (move.showdownId === 'rest' && terrainBlocksStatus(s.terrain()?.kind ?? null, me(), 'slp')) {
      await this.presenter.wait(500);
      s.log.set(L('battle.log.failed'));
      await this.presenter.wait(700);
      return;
    }
    if (recovery.amount > 0) s.applyHp(user, recovery.amount);
    // Roost: the user lands and loses its Flying type until the end of the turn.
    if (move.showdownId === 'roost' && recovery.amount > 0) startRoost(s, user);

    // Rest also puts the user to sleep for two turns.
    if (move.showdownId === 'rest' && recovery.amount > 0) {
      s.patchSlot(user, { status: { ...me().status, major: 'slp', sleepTurns: 3, toxicTurns: 0 } });
    }

    // Heal Bell / Aromatherapy: the whole party's status is cured.
    let teamCure: LogLine | null = null;
    if (TEAM_CURE_MOVES.has(move.showdownId)) {
      const { team, cured } = cureTeamStatus(s.teamOf(user.side));
      s.setTeam(user.side, team);
      const sound = L(
        move.showdownId === 'healbell' ? 'battle.log.healBell' : 'battle.log.aroma',
      );
      teamCure = cured ? joinLines(sound, L('battle.log.teamCured')) : sound;
    }

    // Focus Energy: +1 critical-hit stage until the user leaves the field
    // (passed on by Baton Pass); fails when already active.
    let focusEnergyLine: LogLine | null = null;
    if (move.showdownId === 'focusenergy') {
      if (s.focusEnergy.has(slotKey(user))) focusEnergyLine = L('battle.log.failed');
      else {
        s.focusEnergy.add(slotKey(user));
        focusEnergyLine = L('battle.log.focusEnergy', { name: monRef(me()) });
      }
    }

    const statLogs: LogLine[] = [];
    const sc = this.statChange.resolve(move, me().types, 0, s.rng);
    if (Object.keys(sc.toUser).length) {
      const res = this.statChange.apply(me().boosts, sc.toUser, me().ability);
      s.patchSlot(user, { boosts: res.boosts });
      for (const ch of res.changes) statLogs.push(statChangeMessage(monRef(me()), ch));
    }

    let line: LogLine;
    if (teamCure) line = teamCure;
    else if (focusEnergyLine) line = focusEnergyLine;
    else if (recovery.kind === 'selfHeal' && recovery.amount > 0)
      line = L('battle.log.selfHeal', { name: monRef(me()) });
    else if (recovery.kind === 'selfHeal') line = L('battle.log.failed');
    else if (statLogs.length) line = statLogs.shift() as LogLine;
    else line = L('battle.log.noEffect', { move: moveRef(move) });
    s.log.set(line);

    for (const msg of statLogs) {
      await this.presenter.wait(850);
      s.log.set(msg);
    }
    await this.runBerryChecks([user]); // Rest + Chesto Berry, Curse + White Herb …
    this.queueRecharge(user, move);
  }
}
