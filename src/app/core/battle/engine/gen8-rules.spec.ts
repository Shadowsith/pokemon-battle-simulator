import { MOVE_LIBRARY, Move } from '../../models/move.model';
import { BattlePokemon, freshBoosts, freshStatus } from '../../models/pokemon.model';
import { DamageCalcService } from '../../services/damage-calc.service';
import { StatChangeService } from '../../services/stat-change.service';
import { StatusService } from '../../services/status.service';
import { abilityDefenseMods } from '../ability-effects';
import { Side, Slot } from '../battle-format';
import { BattleEngine } from './battle-engine';
import { BattleState } from './battle-state';
import { Command, CommandRequest, SideController, usableMoves } from './controller';
import { HeadlessPresenter } from './presenter';

/**
 * The Gen 8 rule changes this engine adopted from the older generations
 * (docs/battle-logic-check.md §2.1 table B): dynamic turn order, Destiny
 * Bond failing on consecutive use and X items raising two stages. Expected
 * values follow the reference (@pkmn/sim Gen 8) and Bulbapedia, never the
 * engine's own output.
 *
 * Speeds come from the species' base stats via the damage calc, so the
 * species here are chosen for their base Speed:
 * Ninjask 160 > Electrode 140 > Dugtrio 120 > Nidoking 85.
 */

const moves = (...ids: string[]): Move[] => ids.map((id) => MOVE_LIBRARY.find((m) => m.showdownId === id)!);

function mon(dexId: number, types: string[], hp = 300): BattlePokemon {
  return { dexId, name: `#${dexId}`, maxHp: hp, currentHp: hp, types, status: freshStatus(), boosts: freshBoosts() };
}

/** A side whose positions play a script of commands (one entry per turn, then the first usable move). */
class ScriptedSide implements SideController {
  /** One command factory per turn, applied to every requesting position. */
  readonly turns: ((pos: number, req: CommandRequest) => Command)[] = [];

  constructor(private readonly fallbackToFirstMove = true) {}

  /** Queue one turn: every position plays `pick(pos, req)`. */
  play(pick: (pos: number, req: CommandRequest) => Command): this {
    this.turns.push(pick);
    return this;
  }

  async chooseCommands(reqs: CommandRequest[]): Promise<(Command | null)[]> {
    const turn = this.turns.shift();
    const cmds: (Command | null)[] = [];
    for (const r of reqs) {
      const cmd = turn ? turn(r.slot.pos, r) : null;
      cmds[r.slot.pos] =
        cmd ??
        (this.fallbackToFirstMove
          ? { kind: 'move', move: usableMoves(r)[0].move, target: null }
          : null);
    }
    return cmds;
  }

  async chooseReplacement(_slot: Slot, options: number[]): Promise<number> {
    return options[0];
  }

  async chooseBatonTaker(_slot: Slot, options: number[]): Promise<number> {
    return options[0];
  }

  async choosePivotTaker(_slot: Slot, options: number[]): Promise<number> {
    return options[0];
  }
}

/** The i18n keys of a log line, flattened over joined lines. */
const logKeys = (l: unknown): string[] =>
  l == null
    ? []
    : Array.isArray((l as { join?: unknown[] }).join)
      ? (l as { join: unknown[] }).join.flatMap(logKeys)
      : [(l as { key: string }).key];

/** The scripted move of one command pick, null for anything else. */
const useMove = (id: string) => (): Command => ({ kind: 'move', move: moves(id)[0], target: null });

describe('Gen 8 rules (D1-D3)', () => {
  const calc = new DamageCalcService();
  let state: BattleState;
  let presenter: HeadlessPresenter;
  let engine: BattleEngine;
  let player: ScriptedSide;
  let opponent: ScriptedSide;

  /** A fresh engine whose both sides are scripted. */
  function setup(
    format: 'singles' | 'doubles',
    playerTeam: { mon: BattlePokemon; moves: Move[] }[],
    opponentTeam: { mon: BattlePokemon; moves: Move[] }[],
    seed: string,
  ): void {
    state = new BattleState(calc);
    presenter = new HeadlessPresenter();
    player = new ScriptedSide();
    opponent = new ScriptedSide();
    const controllers: Record<Side, SideController> = { player, opponent };
    engine = new BattleEngine(state, presenter, controllers, calc, new StatusService(), new StatChangeService());

    state.format.set(format);
    state.playerTeam.set(playerTeam.map((p) => p.mon));
    state.opponentTeam.set(opponentTeam.map((p) => p.mon));
    state.playerMovesets.set(playerTeam.map((p) => p.moves));
    state.opponentMovesets.set(opponentTeam.map((p) => p.moves));
    state.activePlayer.set(state.initialActive(playerTeam.length));
    state.activeOpponent.set(state.initialActive(opponentTeam.length));
    state.reseed(seed);
  }

  async function fight(): Promise<void> {
    state.phase.set('fight');
    await engine.run();
  }

  /** Records every performed move as "p0:icywind" in `order` while the battle plays out. */
  function recordMoveOrder(): string[] {
    const order: string[] = [];
    const original = engine.resolver.performMove.bind(engine.resolver);
    spyOn(engine.resolver, 'performMove').and.callFake(async (move, user, target) => {
      order.push(`${user.side === 'player' ? 'p' : 'o'}${user.pos}:${move.showdownId}`);
      await original(move, user, target);
    });
    return order;
  }

  /** Records every log line with the turn it was written in. */
  function recordLog(): { turn: number; keys: string[] }[] {
    const lines: { turn: number; keys: string[] }[] = [];
    const set = state.log.set.bind(state.log);
    spyOn(state.log, 'set').and.callFake((l) => {
      lines.push({ turn: state.turnCount, keys: logKeys(l) });
      set(l);
    });
    return lines;
  }

  describe('D1: dynamic turn order', () => {
    // Ninjask (160) > Electrode (140) > Dugtrio (120) > Nidoking (85).
    it('a mid-turn Speed drop re-sorts the remaining actions (Gen 8)', async () => {
      setup(
        'doubles',
        [
          { mon: mon(291, ['bug', 'flying']), moves: moves('icywind', 'tackle') },
          { mon: mon(51, ['ground']), moves: moves('tackle') },
        ],
        [
          { mon: mon(101, ['electric']), moves: moves('tackle') },
          { mon: mon(34, ['poison', 'ground']), moves: moves('tackle') },
        ],
        'icy-wind',
      );
      player.play((pos) => (pos === 0 ? useMove('icywind')() : useMove('tackle')()));
      const order = recordMoveOrder();
      await fight();

      // Turn-start order: Ninjask 160, Electrode 140, Dugtrio 120, Nidoking 85.
      // Icy Wind drops both foes to -1 Speed (x2/3): Electrode 93.3 < Dugtrio 120,
      // so the slowed faster foe now moves after the user's partner.
      expect(order.slice(0, 4)).toEqual(['p0:icywind', 'p1:tackle', 'o0:tackle', 'o1:tackle']);
    });

    it('a Speed change never crosses priority brackets (Quick Attack still acts first)', async () => {
      setup(
        'doubles',
        [
          { mon: mon(291, ['bug', 'flying']), moves: moves('icywind', 'tackle') },
          { mon: mon(51, ['ground']), moves: moves('tackle') },
        ],
        [
          { mon: mon(101, ['electric']), moves: moves('tackle') },
          { mon: mon(34, ['poison', 'ground']), moves: moves('quickattack') },
        ],
        'priority-brackets',
      );
      player.play((pos) => (pos === 0 ? useMove('icywind')() : useMove('tackle')()));
      // Turn 2: Nidoking (85, dropped to -1 Speed by turn 1's Icy Wind) still
      // acts first with its +1 priority move, before the 160-Speed Ninjask.
      player.play(() => useMove('tackle')());
      opponent.play(() => useMove('tackle')()); // turn 1: both foes tackle
      opponent.play((pos) => (pos === 1 ? useMove('quickattack')() : useMove('tackle')()));
      const order = recordMoveOrder();
      await fight();

      expect(order.length).toBeGreaterThan(4);
      expect(order[4]).toBe('o1:quickattack');
    });

    it('a Speed tie is decided by the seeded rng and replays identically', async () => {
      const run = async () => {
        setup(
          'singles',
          [{ mon: mon(34, ['poison', 'ground']), moves: moves('tackle') }],
          [{ mon: mon(34, ['poison', 'ground']), moves: moves('tackle') }],
          'tie-seed',
        );
        const order = recordMoveOrder();
        await fight();
        return order;
      };
      const first = await run();
      const second = await run();
      expect(first.length).toBeGreaterThan(0);
      expect(second).toEqual(first);
    });
  });

  describe('D2: Destiny Bond fails on consecutive use (Gen 7+)', () => {
    beforeEach(() => {
      setup(
        'singles',
        [{ mon: mon(291, ['bug', 'flying']), moves: moves('tackle', 'destinybond') }],
        [{ mon: mon(34, ['poison', 'ground']), moves: moves('splash', 'tackle') }],
        'destiny-bond',
      );
    });

    it('still takes a direct attacker down when the user faints', async () => {
      player.play(() => useMove('destinybond')());
      opponent.play(() => useMove('tackle')());
      state.patchSlot({ side: 'player', pos: 0 }, { currentHp: 1 });
      await fight();
      // The faster user bonds first; the foe's Tackle KOs it and faints with it.
      expect(state.playerTeam()[0].currentHp).toBe(0);
      expect(state.opponentTeam()[0].currentHp).toBe(0);
    });

    it('fails when the previous Destiny Bond is still up, and works again after another move', async () => {
      const lines = recordLog();
      player.play(() => useMove('destinybond')()); // turn 1: works
      player.play(() => useMove('destinybond')()); // turn 2: fails (Gen 7+)
      player.play(() => useMove('tackle')()); // turn 3: another move
      player.play(() => useMove('destinybond')()); // turn 4: works again
      await fight();

      const keysOf = (turn: number) => lines.filter((l) => l.turn === turn).flatMap((l) => l.keys);
      expect(keysOf(1)).toContain('battle.log.destinyBond');
      expect(keysOf(2)).toContain('battle.log.failed');
      expect(keysOf(2)).not.toContain('battle.log.destinyBond');
      expect(keysOf(4)).toContain('battle.log.destinyBond');
    });

    it('the failed bond is consumed: the next consecutive attempt works again (reference behaviour)', async () => {
      const lines = recordLog();
      player.play(() => useMove('destinybond')()); // works
      player.play(() => useMove('destinybond')()); // fails (previous bond still up)
      player.play(() => useMove('destinybond')()); // works again - the failure consumed the bond
      await fight();
      const keysOf = (turn: number) => lines.filter((l) => l.turn === turn).flatMap((l) => l.keys);
      expect(keysOf(2)).toContain('battle.log.failed');
      expect(keysOf(3)).toContain('battle.log.destinyBond');
    });
  });

  describe('D4: one move dex (stat changes, ability categories)', () => {
    const statChange = new StatChangeService();

    it("Diamond Storm's Gen 8 self boost (+2 Def) applies when the 50 % roll succeeds", () => {
      // Gen 8 data: self: { chance: 50, boosts: { def: 2 } }; Gen 6 has none.
      const r = statChange.resolve(moves('diamondstorm')[0], ['poison', 'ground'], 120, () => 0.4);
      expect(r.toUser).toEqual({ def: 2 });
      expect(r.toTarget).toEqual({});
    });

    it("Diamond Storm's self boost does not apply when the roll fails", () => {
      const r = statChange.resolve(moves('diamondstorm')[0], ['poison', 'ground'], 120, () => 0.6);
      expect(r.toUser).toEqual({});
      expect(r.toTarget).toEqual({});
    });

    it('Water Shuriken is Special for ability category checks (Gen 8), so Fur Coat does not double Def against it', () => {
      const furcoat: BattlePokemon = { ...mon(6, ['fire']), ability: 'furcoat' };
      expect(abilityDefenseMods(furcoat, moves('tackle')[0], 1).defStatMult).toBe(2); // Physical
      expect(abilityDefenseMods(furcoat, moves('watershuriken')[0], 1).defStatMult).toBe(1); // Special
    });
  });
});
