import { Move } from '../../models/move.model';
import { freshBoosts } from '../../models/pokemon.model';
import { DamageCalcService } from '../../services/damage-calc.service';
import { StatChangeService } from '../../services/stat-change.service';
import { StatusService } from '../../services/status.service';
import {
  Side,
  Slot,
  SlotPos,
  livingFoes,
  livingSlots,
  orderActions,
  positions,
  slotKey,
} from '../battle-format';
import { entryHazardDamage, toxicSpikesOnEntry } from '../side-conditions';
import { orderSpeed as fieldOrderSpeed, terrainBlocksStatus } from '../field-effects';
import { BagItemContext, canUseOn } from '../bag-effects';
import { bagItem } from '../../models/bag-item.model';
import { entryAbility } from '../ability-effects';
import { L, abilityRef, monRef } from '../log-line';
import { BattleState } from './battle-state';
import { fieldCountdownPass } from './field-countdown';
import {
  ResidualPasses,
  cursePass,
  grassyHealPass,
  itemPass,
  leechSeedPass,
  bindPass,
  perishPass,
  statusPass,
  tauntPass,
  weatherPass,
} from './volatile-residuals';
import { executeBagAction } from './bag-action';
import { endMoveEffects, entryMoveEffects, moveCountdownPass, nightmarePass, wishPass } from './move-effects';
import { fieldMoveCountdownPass, ringPass } from './field-move-effects';
import { trapImmune } from '../volatiles';
import { Command, CommandRequest, ItemOffer, STRUGGLE_MOVE, SideController, isValidCommand } from './controller';
import { NpcController } from './npc-controller';
import { BattlePresenter } from './presenter';
import { MoveResolver } from './resolver/move-resolver';
import { TurnAction } from './types';

/**
 * The headless battle engine: send-out, collecting every side's commands
 * from its {@link SideController}, running each round in turn order,
 * end-of-turn effects, faints, replacements and the result. It reads and
 * writes a {@link BattleState} and shows everything through a
 * {@link BattlePresenter}, so the same engine runs on the battle page, in
 * tests and (later) on a multiplayer host. Plain class, no DI.
 */
export class BattleEngine {
  /** Plays out single moves. */
  readonly resolver: MoveResolver;

  constructor(
    private readonly state: BattleState,
    private readonly presenter: BattlePresenter,
    private readonly controllers: Record<Side, SideController>,
    private readonly damageCalc: DamageCalcService,
    private readonly status: StatusService,
    private readonly statChange: StatChangeService,
  ) {
    this.resolver = new MoveResolver(state, presenter, damageCalc, status, statChange);
  }

  /**
   * Fight from the send-out to the result: the opponent throws their ball(s)
   * first (cry after each ball animation), then the player throws theirs;
   * then rounds until the battle is decided (or forfeited). The phase is
   * already `fight`.
   */
  async run(): Promise<void> {
    const s = this.state;
    s.isAnimating.set(true);
    await this.presenter.wait(30); // let the slot sprites render

    const oppSlots = livingSlots('opponent', s.field());
    const playerSlots = livingSlots('player', s.field());
    // The leads entered the field now: `fieldSince` backs the Taunt duration
    // bump (a lead taunted on a later turn has been on the field since an
    // earlier one; on turn 1 itself the bump must NOT apply).
    for (const slot of [...oppSlots, ...playerSlots]) {
      s.fieldSince[slotKey(slot)] = s.turnCount + 1;
    }
    this.presenter.hide([...oppSlots, ...playerSlots]);

    const names = (slots: Slot[]) => ({ list: slots.map((slot) => monRef(s.monAt(slot)!)) });
    s.log.set(L('battle.log.sendOutNpc', { npc: s.npcName(), names: names(oppSlots) }));
    for (const slot of oppSlots) {
      await this.presenter.sendOut(slot);
      await this.presenter.wait(150);
      this.presenter.cry(s.monAt(slot)!.dexId);
      await this.presenter.wait(oppSlots.length > 1 ? 350 : 550);
      await this.runEntryAbilities(slot);
    }

    s.log.set(L('battle.log.goPlayer', { names: names(playerSlots) }));
    for (const slot of playerSlots) {
      await this.presenter.sendOut(slot);
      await this.presenter.wait(150);
      this.presenter.cry(s.monAt(slot)!.dexId);
      await this.presenter.wait(playerSlots.length > 1 ? 250 : 300);
      await this.runEntryAbilities(slot);
    }

    await this.runTurns(true);
  }

  /** `side` gives up: the battle is decided on the spot (the player's loss, or win when the other side gives up). */
  forfeit(side: Side = 'player'): void {
    this.endBattle(side === 'player' ? 'loss' : 'win');
    this.state.log.set(
      side === 'player' ? L('battle.log.forfeit') : L('battle.log.forfeitOther', { npc: this.state.npcName() }),
    );
  }

  private endBattle(outcome: 'win' | 'loss'): void {
    const s = this.state;
    // Transform / Roost end with the battle: the parties (and their PP) leave it as they came.
    for (const pos of positions(s.format())) for (const side of ['player', 'opponent'] as const) endMoveEffects(s, { side, pos });
    this.presenter.stopMusic();
    s.outcome.set(outcome);
    s.isAnimating.set(false);
    s.log.set(
      outcome === 'win'
        ? L('battle.log.npcFainted', { npc: s.npcName() })
        : L(
            s.isDoubles() ? 'battle.log.teamFainted' : 'battle.log.monFainted',
            s.isDoubles() ? {} : { name: monRef(s.monAt({ side: 'player', pos: 0 }) ?? s.playerTeam()[0]) },
          ),
    );
    s.phase.set('result');
  }

  // --- command phase ------------------------------------------------------

  /**
   * The battle loop: collect every side's commands, run the round, settle its
   * end and refill fainted positions, until the battle is decided (or left).
   * `announce` puts "Was wird X tun?" in the log; after a normal round the
   * last result line stays readable instead (doubles shows whose turn it is
   * above the menu).
   */
  private async runTurns(announce: boolean): Promise<void> {
    const s = this.state;
    while (s.phase() === 'fight') {
      const commands = await this.collectCommands(announce);
      if (s.phase() !== 'fight') return; // forfeited while choosing
      await this.executeTurn(commands);
      if (await this.finishRound()) return;
      announce = await this.replaceFainted();
    }
  }

  /** Ask each side's controller for its commands; invalid answers fall back to the AI's pick. */
  private async collectCommands(announce: boolean): Promise<Record<Side, (Command | null)[]>> {
    const s = this.state;
    const requests = {
      player: this.requestsFor('player'),
      opponent: this.requestsFor('opponent'),
    };
    // Every living player Pokémon is locked into a charge / recharge turn.
    if (!requests.player.length) await this.presenter.wait(650);
    const ask = (side: Side) =>
      requests[side].length
        ? this.controllers[side].chooseCommands(requests[side], announce)
        : Promise.resolve([]);
    const [player, opponent] = await Promise.all([ask('player'), ask('opponent')]);
    const answers = { player, opponent };
    for (const side of ['player', 'opponent'] as const) {
      const chosen = new Set<number>();
      // Items reserved by earlier commands of the same turn: two positions can't
      // both spend the last Hypertrank, or both revive the same Pokémon.
      const reservedItems = new Map<string, number>();
      const reservedReviveTargets = new Set<number>();
      for (const req of requests[side]) {
        const cmd = answers[side][req.slot.pos] ?? null;
        let valid =
          isValidCommand(req, cmd, s.field()) && !(cmd!.kind === 'switch' && chosen.has(cmd!.to));
        if (valid && cmd?.kind === 'switch') chosen.add(cmd.to);
        if (valid && cmd?.kind === 'item') {
          valid = this.reserveItem(side, req, cmd, reservedItems, reservedReviveTargets);
        }
        if (!valid) answers[side][req.slot.pos] = this.fallbackAi(side).chooseMove(req);
      }
    }
    return answers;
  }

  /**
   * Rule check for an item command beyond {@link isValidCommand}: the bag must
   * still hold the item after earlier reservations, the target must be one of
   * the commanding trainer's own party members and still valid, and a revive
   * target must not be reserved already. Reserves the item when valid.
   */
  private reserveItem(
    side: Side,
    req: CommandRequest,
    cmd: { kind: 'item'; itemId: string; target: number; moveId?: string },
    reservedItems: Map<string, number>,
    reservedReviveTargets: Set<number>,
  ): boolean {
    const s = this.state;
    const bag = s.bagOf(side, req.slot.pos);
    const item = bagItem(cmd.itemId);
    const mon = s.teamOf(side)[cmd.target];
    if (!bag || !item || !mon || !s.ownedBy(side, req.slot.pos, cmd.target)) return false;
    if ((reservedItems.get(cmd.itemId) ?? 0) >= bag.count(cmd.itemId)) return false;
    if (item.effect.kind === 'revive' && reservedReviveTargets.has(cmd.target)) return false;
    if (!canUseOn(item, mon, cmd.moveId ?? null, this.bagCtx(side, cmd.target))) return false;
    reservedItems.set(cmd.itemId, (reservedItems.get(cmd.itemId) ?? 0) + 1);
    if (item.effect.kind === 'revive') reservedReviveTargets.add(cmd.target);
    return true;
  }

  /** The item-rule context of one party member of `side`. */
  private bagCtx(side: Side, partyIdx: number): BagItemContext {
    const s = this.state;
    const ctx: BagItemContext = {
      moves: s.movesFor(side, partyIdx),
      ppOf: (moveId) => {
        if (!s.ppSides[side]) return null;
        const move = ctx.moves.find((m) => m.showdownId === moveId);
        return s.movePp()[s.ppKey(side, partyIdx, moveId)] ?? (move ? this.damageCalc.maxPp(move) : null);
      },
      maxPp: (move) => this.damageCalc.maxPp(move),
    };
    return ctx;
  }

  /** What each living, unlocked position of `side` may do this turn. */
  private requestsFor(side: Side): CommandRequest[] {
    const s = this.state;
    const requests: CommandRequest[] = [];
    for (const pos of positions(s.format())) {
      const slot: Slot = { side, pos };
      if (!s.alive(slot) || s.chargeOf(slot) || s.chain[slotKey(slot)]?.locked) continue;
      const idx = s.partyIdxAt(slot);
      const mon = s.monAt(slot)!;
      let moves = s.movesFor(side, idx).map((move) => ({
        move,
        pp: s.ppSides[side] ? (s.movePp()[s.ppKey(side, idx, move.showdownId)] ?? this.damageCalc.maxPp(move)) : null,
        locked: s.moveLockReason(side, idx, mon, move),
      }));
      // Gen 4+: a PP-tracked Pokémon with no usable move (every PP spent, or
      // locked into a 0-PP move) is offered only Struggle.
      if (s.ppSides[side] && !moves.some((o) => !o.locked && (o.pp === null || o.pp > 0))) {
        moves = [{ move: STRUGGLE_MOVE, pp: null, locked: null }];
      }
      requests.push({
        slot,
        moves,
        // A trapped Pokémon (Mean Look, Block) cannot switch out - the menu
        // greys the reserves out; replacements after a faint still happen.
        // Ghost types slip out of every trap, binding moves included (Gen 6+).
        switches: (s.isTrapped(slot) && !trapImmune(mon.types)) || s.fx.ingrained.has(slotKey(slot)) ? [] : s.bench(side, pos),
        items: this.itemOffers(side, pos),
      });
    }
    return requests;
  }

  /**
   * The bag items the trainer of position `pos` may use right now, each with
   * its valid targets (own party members, active or benched). Empty when the
   * bag is empty / items are disallowed / the per-battle use limit is reached.
   */
  private itemOffers(side: Side, pos: SlotPos): ItemOffer[] {
    const s = this.state;
    const bag = s.bagOf(side, pos);
    if (!bag || bag.isEmpty) return [];
    if (s.maxItemUses > 0 && s.itemUses[side].length >= s.maxItemUses) return [];
    const offers: ItemOffer[] = [];
    const activeIdx = s.partyIdxAt({ side, pos });
    for (const { item } of bag.entries()) {
      const targets = s
        .teamOf(side)
        .map((mon, idx) => {
          if (!s.ownedBy(side, pos, idx)) return -1;
          // X items only ever target the active Pokémon of the commanding position.
          if (item.effect.kind === 'boost' && idx !== activeIdx) return -1;
          return canUseOn(item, mon, null, this.bagCtx(side, idx)) ? idx : -1;
        })
        .filter((idx) => idx >= 0);
      if (targets.length) offers.push({ itemId: item.id, targets });
    }
    return offers;
  }

  /** The AI that stands in for an invalid command (a buggy or tampered controller); it never spends items. */
  private fallbackAi(side: Side): NpcController {
    return new NpcController(this.state, this.damageCalc, side, (ms) => this.presenter.wait(ms), false);
  }

  private moveAction(slot: Slot, move: Move, target: Slot | null): TurnAction {
    this.state.chosenMoves[slotKey(slot)] = move;
    return {
      slot,
      partyIdx: this.state.partyIdxAt(slot),
      kind: 'move',
      move,
      target,
      priority: this.damageCalc.movePriority(move),
      speed: this.orderSpeed(slot),
    };
  }

  /**
   * The Speed value that orders actions and end-of-turn passes (Gen 8, like
   * @pkmn/sim's `getActionSpeed`): the effective Speed, doubled under the
   * side's Tailwind and inverted under Trick Room (`10000 - speed`), so a
   * slower Pokémon moves first within its priority bracket and the
   * end-of-turn residuals run in the same (inverted) Speed order.
   */
  private orderSpeed(slot: Slot): number {
    const s = this.state;
    const mon = s.monAt(slot);
    if (!mon) return 0;
    return fieldOrderSpeed(
      this.damageCalc.effectiveSpeed(mon, s.weather()?.kind ?? null),
      s.tailwind()[slot.side] > 0,
      !!s.trickRoom(),
    );
  }

  /**
   * The living active slots in end-of-turn order: (Trick Room-inverted)
   * Speed, fastest first - @pkmn/sim sorts its residual handlers the same
   * way. Ties keep their player-first order (no rng draws), a documented
   * deviation from the sim's tie shuffle.
   */
  private residualOrder(): Slot[] {
    const s = this.state;
    return [...livingSlots('player', s.field()), ...livingSlots('opponent', s.field())].sort(
      (a, b) => this.orderSpeed(b) - this.orderSpeed(a),
    );
  }

  /**
   * One round: collect every active Pokémon's action (player commands, NPC
   * picks, locked charge / recharge turns), run them in turn order, then
   * {@link finishRound}.
   */
  private async executeTurn(cmds: Record<Side, (Command | null)[]>): Promise<void> {
    const s = this.state;
    s.isAnimating.set(true);
    s.turnCount++;
    s.clearTurnVolatiles();

    const actions: TurnAction[] = [];
    for (const side of ['player', 'opponent'] as const) {
      for (const pos of positions(s.format())) {
        const slot: Slot = { side, pos };
        if (!s.alive(slot)) continue;
        const locked = s.chargeOf(slot);
        if (locked) {
          s.chosenActions[slotKey(slot)] = this.damageCalc.isStatusMove(locked.move) ? 'status' : 'damaging';
          actions.push(this.moveAction(slot, locked.move, locked.target ?? null));
          continue;
        }
        const rolling = s.chain[slotKey(slot)];
        if (rolling?.locked) {
          s.chosenActions[slotKey(slot)] = 'damaging';
          actions.push(this.moveAction(slot, rolling.move, null));
          continue;
        }
        const cmd = cmds[side][pos];
        if (!cmd) continue;
        if (cmd.kind === 'switch') {
          s.chosenActions[slotKey(slot)] = 'other';
          actions.push({
            slot,
            partyIdx: s.partyIdxAt(slot),
            kind: 'switch',
            switchTo: cmd.to,
            priority: 0,
            speed: this.orderSpeed(slot),
          });
        } else if (cmd.kind === 'item') {
          s.chosenActions[slotKey(slot)] = 'other';
          actions.push({
            slot,
            partyIdx: s.partyIdxAt(slot),
            kind: 'item',
            itemId: cmd.itemId,
            itemTarget: cmd.target,
            moveId: cmd.moveId,
            priority: 0,
            speed: 0,
          });
        } else {
          // Sucker Punch's condition: a target that committed to a damaging
          // move it has not used yet can be struck first.
          s.chosenActions[slotKey(slot)] = this.damageCalc.isStatusMove(cmd.move) ? 'status' : 'damaging';
          // PP is spent when the move is committed (the charge turn), not on
          // release. Struggle does not use PP.
          if (s.ppSides[side] && cmd.move.showdownId !== 'struggle') {
            const key = s.ppKey(side, s.partyIdxAt(slot), cmd.move.showdownId);
            const remaining = s.movePp()[key] ?? this.damageCalc.maxPp(cmd.move);
            s.movePp.update((m) => ({ ...m, [key]: remaining - 1 }));
          }
          actions.push(this.moveAction(slot, cmd.move, cmd.target));
        }
      }
    }

    // Gen 8: turn order is dynamic. Items and switches keep their fixed
    // lead; after every action the remaining actions are re-sorted by their
    // current Speed, so a Pokémon slowed (Icy Wind) or sped up mid-round
    // moves in its new position. Priority brackets stay fixed at the values
    // decided when the round started. The random tie order is drawn once
    // here, one draw per action, and reused by every re-sort - the round's
    // rng call sequence stays the same as before, and a speed tie keeps the
    // order it was dealt for the whole round.
    await this.resolver.announceFocusPunches(
      actions.filter((a) => a.kind === 'move' && a.move?.showdownId === 'focuspunch').map((a) => a.slot),
    );
    const ties: Record<string, number> = {};
    for (const a of actions) ties[slotKey(a.slot)] = s.rng();
    let first = true;
    let remaining = orderActions(actions, s.rng, actions.map((a) => ties[slotKey(a.slot)]));
    while (remaining.length) {
      if (s.battleDecided()) break;
      const a = remaining.shift()!;
      if (s.partyIdxAt(a.slot) !== a.partyIdx || !s.alive(a.slot)) continue; // KO'd or switched out
      if (!first) await this.presenter.wait(550);
      first = false;
      if (a.kind === 'switch') {
        // Pursuit: a chase on the switching position lands before the switch;
        // if it faints the target, nobody leaves the field.
        const fleeing = await this.runPursuitChases(remaining, a.slot);
        if (fleeing) await this.switchSlot(a.slot, a.switchTo!);
      } else if (a.kind === 'item') {
        await executeBagAction(s, this.presenter, this.damageCalc, a as TurnAction & { kind: 'item' });
      } else {
        await this.resolver.performMove(a.move!, a.slot, a.target ?? null);
        await this.switchOutsAfterMove();
      }
      s.moved.add(slotKey(a.slot));
      await this.settleFaints();
      if (remaining.length > 1) remaining = this.resortActions(remaining, ties);
    }
  }

  /**
   * The round's remaining actions, re-sorted by their current Speed (Gen 8
   * dynamic turn order) with the tie order drawn at the start of the round.
   * Items keep their fixed queue order; a slot whose Pokémon left the field
   * or fainted can no longer act and sorts last (its action is dropped by
   * the caller anyway).
   */
  private resortActions(remaining: TurnAction[], ties: Record<string, number>): TurnAction[] {
    const s = this.state;
    return orderActions(
      remaining.map((a) => {
        if (a.kind === 'item') return a;
        const mon = s.monAt(a.slot);
        return {
          ...a,
          speed: mon && mon.currentHp > 0 ? this.orderSpeed(a.slot) : 0,
        };
      }),
      s.rng,
      remaining.map((a) => ties[slotKey(a.slot)]),
    );
  }

  /**
   * Pursuit (its last rules, Gen 7 - Gen 8 dropped the move): when a Pokémon
   * that a Pursuit is aimed at switches out, the chase hits it BEFORE it
   * leaves and at double base power. The chases run first, their actions drop
   * out of the round, and the caller re-checks whether the position can still
   * switch at all (a KO cancels the switch). Returns that answer.
   *
   * A pivot (U-turn, Volt Switch) and every other move-driven switch happen
   * after their own move, so they are not chased - only a commanded switch is.
   */
  private async runPursuitChases(remaining: TurnAction[], switching: Slot): Promise<boolean> {
    const s = this.state;
    const chases = remaining.filter((a) => {
      if (a.kind !== 'move' || a.move?.showdownId !== 'pursuit') return false;
      if (s.partyIdxAt(a.slot) !== a.partyIdx || !s.alive(a.slot)) return false;
      const aimed = this.chaseTargetOf(a);
      return !!aimed && slotKey(aimed) === slotKey(switching);
    });
    for (const chase of chases) {
      remaining.splice(remaining.indexOf(chase), 1);
      const target = this.chaseTargetOf(chase)!;
      s.log.set(
        L('battle.log.pursuit', {
          name: monRef(s.monAt(chase.slot)!),
          target: monRef(s.monAt(target)!),
        }),
      );
      await this.presenter.wait(650);
      await this.resolver.performMove(chase.move!, chase.slot, target, true);
      s.moved.add(slotKey(chase.slot));
    }
    return s.alive(switching);
  }

  /**
   * The slot a Pursuit action is aimed at: its chosen target, or the only
   * living foe (a target-less command in singles). Doubles without a chosen
   * target is ambiguous and chases nobody.
   */
  private chaseTargetOf(a: TurnAction): Slot | null {
    if (a.target) return a.target;
    const foes = livingFoes(a.slot, this.state.field());
    return foes.length === 1 ? foes[0] : null;
  }

  /**
   * The end of the round, following @pkmn/sim's Residual event order (Gen 8,
   * `docs/battle-logic-check.md` §5.6): the weather upkeep with its chip
   * damage and the weather abilities (order 1), Future Sight / Doom Desire
   * (3), Grassy Terrain's heal (5, sub-order 2), Leftovers / Black Sludge
   * (5, sub-order 4), Leech Seed (8), poison / toxic (9), burn (10), a
   * Ghost's Curse (12), the Taunt countdown (15), the Encore countdown (16),
   * the Perish Song count (24), then the order-26/27 countdowns
   * (field-countdown.ts): the screens (26, sub-orders 1/2), Tailwind
   * (26, sub-order 5), Trick Room (27, sub-order 1) and the terrain (27,
   * sub-order 7). Within one step the Pokémon go in Speed order - inverted
   * under Trick Room, like the sim's `speedSort` over the residual handlers.
   * The passes themselves live in volatile-residuals.ts / field-countdown.ts.
   */
  private async finishRound(): Promise<boolean> {
    const s = this.state;
    const p: ResidualPasses = {
      s,
      presenter: this.presenter,
      resolver: this.resolver,
      order: () => this.residualOrder(),
    };
    await this.settleFaints();
    if (await this.checkEnd()) return true;

    // Weather upkeep (1): chip damage and the weather abilities, then the
    // weather's own countdown.
    await weatherPass(p);
    await this.settleFaints();
    if (await this.checkEnd()) return true;

    await this.landFutureAttacks();
    await wishPass(p); // Wish (4)
    await this.settleFaints();
    if (await this.checkEnd()) return true;

    // Grassy Terrain's 1/16 heal for grounded Pokémon (5.2)...
    await grassyHealPass(p);
    // ...Leftovers / Black Sludge (5.4)...
    await itemPass(p);
    await ringPass(p); // Aqua Ring (6), Ingrain (7)
    await this.settleFaints();
    if (await this.checkEnd()) return true;
    // ...Leech Seed (8)...
    await leechSeedPass(p);
    await bindPass(p);
    await this.settleFaints();
    if (await this.checkEnd()) return true;
    // ...poison / toxic (9), burn (10)...
    await statusPass(p, this.status);
    // ...a Ghost's Curse (12)...
    await cursePass(p);
    await nightmarePass(p); // Nightmare (11)
    await this.settleFaints();
    if (await this.checkEnd()) return true;
    // ...the Taunt countdown (15), then the Encore countdown (16)...
    await tauntPass(p);
    await this.tickEncores();
    await moveCountdownPass(p); // Disable (17), Yawn (23), Roost's end
    await fieldMoveCountdownPass(p); // Magnet Rise, Heal Block, Embargo, Mist, Safeguard, Gravity, rooms …
    // ...the Perish Song count (24; a count that runs out faints the Pokémon,
    // in the same Speed order the reference sorts its handlers by)...
    await perishPass(p, () => this.settleFaints());
    await this.settleFaints();
    if (await this.checkEnd()) return true;
    // ...and the order-26/27 countdowns (screens, Tailwind, Trick Room,
    // terrain) in field-countdown.ts.
    await fieldCountdownPass(s, this.presenter);
    return false;
  }

  private async checkEnd(): Promise<boolean> {
    const s = this.state;
    const opponentsFainted = s.opponentTeam().every((p) => p.currentHp <= 0);
    const playerFainted = s.playerTeam().every((p) => p.currentHp <= 0);
    if (!opponentsFainted && !playerFainted) return false;
    await this.presenter.wait(350);
    // Gen 5+ (@pkmn/sim `checkWin`): when the last Pokémon on BOTH sides
    // faint in the same exchange, the side of the Pokémon that fainted LAST
    // wins - the side whose last Pokémon fainted first loses. There is no
    // tie; `faintOrder` records the knock-out order of the whole battle.
    let outcome: 'win' | 'loss';
    if (opponentsFainted && playerFainted) {
      const last = s.faintOrder[s.faintOrder.length - 1];
      outcome = !last || last.startsWith('p') ? 'win' : 'loss';
    } else {
      outcome = opponentsFainted ? 'win' : 'loss';
    }
    this.endBattle(outcome);
    return true;
  }

  /** Foreseen attacks (Future Sight, Doom Desire) count down at the end of each round and land at 0. */
  private async landFutureAttacks(): Promise<void> {
    const s = this.state;
    for (const [key, attack] of Object.entries(s.futureAttacks)) {
      if (attack.turns > 1) {
        s.futureAttacks[key] = { ...attack, turns: attack.turns - 1 };
        continue;
      }
      delete s.futureAttacks[key];
      if (s.battleDecided()) continue;
      await this.resolver.performFutureHit(attack);
    }
  }

  /** Encores count down at the end of each round; the lock lifts after the last one. */
  private async tickEncores(): Promise<void> {
    const s = this.state;
    for (const [key, enc] of Object.entries(s.encores)) {
      if (enc.turns > 1) {
        s.encores[key] = { ...enc, turns: enc.turns - 1 };
        continue;
      }
      delete s.encores[key];
      const mon = s.monAt({
        side: key.startsWith('p') ? 'player' : 'opponent',
        pos: Number(key.slice(1)) as SlotPos,
      });
      if (mon && mon.currentHp > 0) {
        s.log.set(L('battle.log.encoreEnd', { name: monRef(mon) }));
        await this.presenter.wait(800);
      }
    }
  }

  /** Play the faint drop for any active Pokémon that just hit 0 HP (once). */
  private async settleFaints(): Promise<void> {
    const s = this.state;
    for (const side of ['player', 'opponent'] as const) {
      for (const pos of positions(s.format())) {
        const slot: Slot = { side, pos };
        const mon = s.monAt(slot);
        const key = slotKey(slot);
        if (!mon || mon.currentHp > 0 || s.faintDone[key]) continue;
        s.faintDone[key] = true;
        s.faintTurn[side] = s.turnCount;
        s.setCharge(slot, null); // a fainted Pokémon drops any charge
        endMoveEffects(s, slot);
        s.cursed.delete(key);
        s.destinyBonds.delete(key);
        s.flinches.delete(key);
        delete s.lastMoves[key];
        delete s.chain[key];
        delete s.stockpile[key];
        delete s.bide[key];
        s.restoreMimic(slot);
        delete s.encores[key];
        // Volatiles that end with the Pokémon: a trap it laid (its targets
        // are free once the trapper is gone), its own Taunt, seed and count.
        s.clearTaunt(slot);
        s.clearLeechSeed(slot);
        s.clearPerish(slot);
        s.clearTrap(slot);
        s.clearTrapsOf(slot);
        delete s.fieldSince[key];
        await this.dropSubstitute(slot); // …and its Substitute, so the Pokémon itself faints
        s.log.set(L('battle.log.monFainted', { name: monRef(mon) }));
        await this.presenter.wait(250);
        this.presenter.cry(mon.dexId, true);
        await this.presenter.faint(slot);
      }
    }
  }

  // --- switching ------------------------------------------------------

  /**
   * Refill fainted positions, the opponent's first, each from its side's
   * controller. True when the player sent someone in (the next command
   * phase then asks "Was wird X tun?").
   */
  private async replaceFainted(): Promise<boolean> {
    const s = this.state;
    let playerSentIn = false;
    for (const side of ['opponent', 'player'] as const) {
      for (const pos of positions(s.format())) {
        const slot: Slot = { side, pos };
        const bench = s.bench(side, pos);
        if (s.alive(slot) || !bench.length) continue; // nobody (of its owner's) left - the position stays empty
        const next = await this.controllers[side].chooseReplacement(slot, bench);
        s.setCharge(slot, null);
        await this.sendIn(slot, bench.includes(next) ? next : bench[0]);
        if (side === 'player') playerSentIn = true;
      }
    }
    return playerSentIn;
  }

  /** Bring a fresh Pokémon into a slot whose occupant fainted or was dragged out (no recall). */
  async sendIn(slot: Slot, partyIdx: number, dragged = false): Promise<void> {
    const s = this.state;
    s.setActive(slot.side, slot.pos, partyIdx);
    s.fx.clearSlot(slotKey(slot));
    s.setSubstitute(slot, 0);
    s.cursed.delete(slotKey(slot));
    s.destinyBonds.delete(slotKey(slot));
    s.focusEnergy.delete(slotKey(slot));
    s.flinches.delete(slotKey(slot));
    delete s.lastMoves[slotKey(slot)];
    delete s.chain[slotKey(slot)];
    delete s.stockpile[slotKey(slot)];
    delete s.bide[slotKey(slot)];
    delete s.encores[slotKey(slot)];
    s.faintDone[slotKey(slot)] = false;
    // The new occupant starts fresh: the old one's Taunt, seed and count are
    // gone (Baton Pass re-adds the ones that travel), and any trap the
    // previous occupant had laid ends with it leaving the field.
    s.clearTaunt(slot);
    s.clearLeechSeed(slot);
    s.clearPerish(slot);
    s.clearTrap(slot);
    s.clearTrapsOf(slot);
    s.fieldSince[slotKey(slot)] = s.turnCount;
    await this.presenter.prepareSendOut(slot);
    const mon = s.monAt(slot)!;
    s.log.set(
      dragged
        ? L('battle.log.draggedIn', { name: monRef(mon) })
        : slot.side === 'player'
          ? L('battle.log.goAlone', { name: monRef(mon) })
          : L('battle.log.sendOutNpc', { npc: s.npcName(), names: monRef(mon) }),
    );
    await this.presenter.sendOut(slot);
    await this.presenter.wait(120);
    this.presenter.cry(mon.dexId);
    await this.presenter.wait(250);
    await entryMoveEffects(s, this.presenter, this.statChange, slot); // Healing Wish, Sticky Web
    await this.applyEntryHazards(slot);
    await this.runEntryAbilities(slot);
  }

  /**
   * The hazards on `slot`'s own side hit a Pokémon as it enters (replacements,
   * switches, Baton Pass and Whirlwind entries included): Spikes damage by
   * layer count and Stealth Rock × Rock effectiveness only touch grounded
   * Pokémon, Stealth Rock hits everything, and Toxic Spikes poison a grounded
   * Pokémon - unless a grounded Poison-type soaks the layers up.
   */
  private async applyEntryHazards(slot: Slot): Promise<void> {
    const s = this.state;
    const mon = s.monAt(slot);
    if (!mon || mon.currentHp <= 0) return;
    const conditions = s.conditionsOf(slot.side);
    for (const hit of entryHazardDamage(conditions, mon)) {
      const now = s.monAt(slot)!;
      s.applyHp(slot, -hit.damage);
      s.log.set(
        L(hit.kind === 'stealthrock' ? 'battle.log.hazard.stealthRock' : 'battle.log.hazard.spikes', {
          name: monRef(now),
        }),
      );
      await this.presenter.wait(700);
    }
    const toxic = toxicSpikesOnEntry(conditions, s.monAt(slot)!);
    if (toxic.absorb) {
      s.clearToxicSpikes(slot.side);
      s.log.set(L('battle.log.hazard.toxicSpikesAbsorb', { name: monRef(s.monAt(slot)!) }));
      await this.presenter.wait(700);
    } else if (
      toxic.status &&
      !terrainBlocksStatus(s.terrain()?.kind ?? null, s.monAt(slot)!, toxic.status, !!s.chargeOf(slot)?.semiInvuln)
    ) {
      const now = s.monAt(slot)!;
      s.patchSlot(slot, { status: this.status.applyInfliction(now, toxic.status) });
      s.log.set(this.status.inflictionMessage(monRef(now), toxic.status));
      await this.presenter.wait(700);
    }
    if (!s.alive(slot)) await this.settleFaints();
  }

  /**
   * The entering Pokémon's ability fires (Gen 8): weather setters (Drizzle …)
   * and stat drops on the foes (Intimidate). Marks the ability as revealed.
   */
  private async runEntryAbilities(slot: Slot): Promise<void> {
    const s = this.state;
    const mon = s.monAt(slot);
    if (!mon?.ability) return;
    const entry = entryAbility(mon);
    if (!entry) return;
    s.patchSlot(slot, { abilityRevealed: true });
    const name = monRef(mon);
    const ability = abilityRef(mon.ability);
    if (entry.weather && s.weather()?.kind !== entry.weather) {
      s.setWeather(entry.weather);
      s.log.set(
        L('battle.log.ability.weather', {
          name,
          ability,
          weather: L(`battle.weatherName.${entry.weather}`),
        }),
      );
      await this.presenter.wait(800);
    }
    if (entry.statDrop) {
      for (const foe of livingFoes(slot, s.field())) {
        const fm = s.monAt(foe);
        if (!fm) continue;
        const res = this.statChange.apply(fm.boosts, { [entry.statDrop.stat]: entry.statDrop.delta });
        s.patchSlot(foe, { boosts: res.boosts });
        s.log.set(
          L('battle.log.ability.statDrop', {
            name,
            ability,
            stat: L(`stat.${entry.statDrop.stat}`),
            target: monRef(fm),
          }),
        );
        await this.presenter.wait(850);
      }
    }
  }

  /** A voluntary switch during a turn: recall the current Pokémon, send in `to`. */
  async switchSlot(slot: Slot, to: number): Promise<void> {
    const s = this.state;
    const out = s.monAt(slot);
    if (!out || s.teamOf(slot.side)[to]?.currentHp <= 0 || s.activeOf(slot.side).includes(to))
      return;
    await this.leaveField(slot);
    s.log.set(L('battle.log.recall', { name: monRef(out) }));
    await this.presenter.recall(slot);
    await this.sendIn(slot, to);
  }

  /**
   * Switches a move asked for: Pokémon blown / dragged out (Whirlwind …) are
   * replaced by a random healthy reserve (their sprite is already off-screen);
   * a Baton Pass user is recalled and a reserve - the player's pick, the
   * NPC's best matchup - takes over its stat stages, confusion and Substitute;
   * a pivot (U-turn, Volt Switch) is simply recalled and a reserve of its
   * owner's choice takes the position over.
   */
  async switchOutsAfterMove(): Promise<void> {
    const s = this.state;
    const drags = s.dragOuts;
    s.dragOuts = [];
    for (const slot of drags) {
      const bench = s.bench(slot.side, slot.pos);
      if (!bench.length) continue;
      await this.leaveField(slot);
      await this.sendIn(slot, bench[Math.floor(s.rng() * bench.length)], true);
    }

    const passes = s.batonPasses;
    s.batonPasses = [];
    for (const slot of passes) {
      const out = s.monAt(slot);
      if (!out || out.currentHp <= 0 || !s.bench(slot.side, slot.pos).length) continue;
      const passed = {
        boosts: out.boosts,
        confusionTurns: out.status.confusionTurns,
        sub: s.substituteOf(slot),
        cursed: s.cursed.has(slotKey(slot)),
        focusEnergy: s.focusEnergy.has(slotKey(slot)),
        // A Leech Seed and a Perish Song count travel through Baton Pass
        // (the taker inherits the slot); a Taunt and a trap do not.
        seededBy: s.seededBy(slot),
        perish: s.perishOf(slot),
      };
      const bench = s.bench(slot.side, slot.pos);
      const picked = await this.controllers[slot.side].chooseBatonTaker(slot, bench);
      const to = bench.includes(picked) ? picked : bench[0];
      await this.leaveField(slot);
      s.log.set(L('battle.log.recall', { name: monRef(out) }));
      await this.presenter.recall(slot);
      await this.sendIn(slot, to);
      const taker = s.monAt(slot)!;
      s.patchSlot(slot, {
        boosts: passed.boosts,
        status: { ...taker.status, confusionTurns: passed.confusionTurns },
      });
      if (passed.cursed) s.cursed.add(slotKey(slot));
      if (passed.focusEnergy) s.focusEnergy.add(slotKey(slot));
      if (passed.seededBy) {
        // The seed keeps pointing at the seeder's position; only the drained
        // Pokémon changed.
        s.leechSeededBy.update((m) => ({ ...m, [slotKey(slot)]: passed.seededBy! }));
      }
      if (passed.perish > 0) {
        s.perishCounters.update((c) => ({ ...c, [slotKey(slot)]: passed.perish }));
      }
      if (passed.sub > 0) {
        await this.presenter.substitute(slot, () => s.setSubstitute(slot, passed.sub));
      }
      s.log.set(L('battle.log.batonPass', { name: monRef(taker) }));
      await this.presenter.wait(700);
    }

    const pivots = s.pivotOuts;
    s.pivotOuts = [];
    for (const slot of pivots) {
      const out = s.monAt(slot);
      const bench = s.bench(slot.side, slot.pos);
      if (!out || out.currentHp <= 0 || !bench.length) continue;
      const picked = await this.controllers[slot.side].choosePivotTaker(slot, bench);
      const to = bench.includes(picked) ? picked : bench[0];
      await this.leaveField(slot);
      s.log.set(L('battle.log.recall', { name: monRef(out) }));
      await this.presenter.recall(slot);
      await this.sendIn(slot, to);
      await this.presenter.wait(700);
    }
  }

  /**
   * Leaving the field clears volatiles: confusion ends, the toxic counter
   * resets, all stat stages are lost, a two-turn move is cancelled, a curse
   * ends and a Substitute is dropped - and so do the Taunt, a Leech Seed, a
   * Perish Song count, the Pokémon's own trap and every trap it laid (the
   * trapper is gone, its targets are free).
   */
  private async leaveField(slot: Slot): Promise<void> {
    const s = this.state;
    const out = s.monAt(slot);
    if (!out) return;
    s.patchSlot(slot, {
      status: { ...out.status, confusionTurns: 0, toxicTurns: out.status.major === 'tox' ? 1 : 0 },
      boosts: freshBoosts(),
    });
    s.protectStreak[s.streakKey(slot)] = 0;
    endMoveEffects(s, slot); // Transform, Roost, Disable, Yawn …
    s.restoreMimic(slot);
    s.clearChoiceLock(slot);
    s.setCharge(slot, null);
    s.cursed.delete(slotKey(slot));
    s.destinyBonds.delete(slotKey(slot));
    s.focusEnergy.delete(slotKey(slot));
    s.flinches.delete(slotKey(slot));
    delete s.lastMoves[slotKey(slot)];
    delete s.chain[slotKey(slot)];
    delete s.stockpile[slotKey(slot)];
    delete s.bide[slotKey(slot)];
    delete s.encores[slotKey(slot)];
    s.clearTaunt(slot);
    s.clearLeechSeed(slot);
    s.clearPerish(slot);
    s.clearTrap(slot);
    s.clearTrapsOf(slot);
    delete s.fieldSince[slotKey(slot)];
    await this.dropSubstitute(slot);
  }

  /** Take down a Substitute without its fade (the Pokémon is leaving or fainting anyway). */
  private async dropSubstitute(slot: Slot): Promise<void> {
    if (this.state.substituteOf(slot) <= 0) return;
    this.state.setSubstitute(slot, 0);
    await this.presenter.wait(60); // let the sprite src rebind to the Pokémon
  }
}
