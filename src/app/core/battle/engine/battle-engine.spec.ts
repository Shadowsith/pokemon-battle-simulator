import { MOVE_LIBRARY, Move } from '../../models/move.model';
import { BattlePokemon, Boosts, freshBoosts, freshStatus } from '../../models/pokemon.model';
import { DamageCalcService } from '../../services/damage-calc.service';
import { StatChangeService } from '../../services/stat-change.service';
import { StatusService } from '../../services/status.service';
import { Slot } from '../battle-format';
import { BattleEngine } from './battle-engine';
import { BattleState } from './battle-state';
import { Command, CommandRequest, SideController, usableMoves } from './controller';
import { NpcController } from './npc-controller';
import { HeadlessPresenter } from './presenter';

const moves = (...ids: string[]): Move[] => ids.map((id) => MOVE_LIBRARY.find((m) => m.showdownId === id)!);

function mon(dexId: number, types: string[], hp = 300): BattlePokemon {
  return { dexId, name: `#${dexId}`, maxHp: hp, currentHp: hp, types, status: freshStatus(), boosts: freshBoosts() };
}

/**
 * A player that plays a script of commands (one entry per turn, then the first
 * usable move), records every request and answers picks with `pick`.
 */
class ScriptedPlayer implements SideController {
  readonly requests: CommandRequest[][] = [];
  readonly picks: { kind: 'replace' | 'baton' | 'pivot'; slot: Slot; options: number[] }[] = [];

  constructor(
    private readonly script: ((req: CommandRequest) => Command)[] = [],
    private readonly pick: (options: number[]) => number = (o) => o[0],
  ) {}

  async chooseCommands(reqs: CommandRequest[]): Promise<(Command | null)[]> {
    this.requests.push(reqs);
    const turn = this.script.shift();
    const cmds: (Command | null)[] = [];
    for (const r of reqs) {
      cmds[r.slot.pos] = turn ? turn(r) : { kind: 'move', move: usableMoves(r)[0].move, target: null };
    }
    return cmds;
  }

  async chooseReplacement(slot: Slot, options: number[]): Promise<number> {
    this.picks.push({ kind: 'replace', slot, options });
    return this.pick(options);
  }

  async chooseBatonTaker(slot: Slot, options: number[]): Promise<number> {
    this.picks.push({ kind: 'baton', slot, options });
    return this.pick(options);
  }

  async choosePivotTaker(slot: Slot, options: number[]): Promise<number> {
    this.picks.push({ kind: 'pivot', slot, options });
    return this.pick(options);
  }
}

const useMove = (id: string) => (): Command => ({ kind: 'move', move: moves(id)[0], target: null });

const P0: Slot = { side: 'player', pos: 0 };
const O0: Slot = { side: 'opponent', pos: 0 };

/** The headless engine: plain classes, no Angular DI, no page, no DOM. */
describe('BattleEngine (headless)', () => {
  const calc = new DamageCalcService();
  let state: BattleState;
  let presenter: HeadlessPresenter;
  let engine: BattleEngine;
  let player: SideController;

  /** A fresh engine with the AI on both sides (`player` may be swapped per test). */
  function setup(format: 'singles' | 'doubles', partySize: number, seed: string): void {
    state = new BattleState(calc);
    presenter = new HeadlessPresenter();
    const ai = (side: 'player' | 'opponent') => new NpcController(state, calc, side, async () => {});
    player = ai('player');
    const controllers = {
      player: {
        chooseCommands: (r: CommandRequest[], a: boolean) => player.chooseCommands(r, a),
        chooseReplacement: (s: Slot, o: number[]) => player.chooseReplacement(s, o),
        chooseBatonTaker: (s: Slot, o: number[]) => player.chooseBatonTaker(s, o),
        choosePivotTaker: (s: Slot, o: number[]) => player.choosePivotTaker(s, o),
      },
      opponent: ai('opponent'),
    };
    engine = new BattleEngine(state, presenter, controllers, calc, new StatusService(), new StatChangeService());

    const n = format === 'doubles' ? 2 : 1;
    state.format.set(format);
    state.playerTeam.set(Array.from({ length: partySize }, () => mon(6, ['fire', 'flying'])));
    state.opponentTeam.set(Array.from({ length: partySize }, () => mon(3, ['grass', 'poison'])));
    state.playerMovesets.set(state.playerTeam().map(() => moves('flamethrower', 'airslash')));
    state.opponentMovesets.set(state.opponentTeam().map(() => moves('vinewhip', 'sludgebomb')));
    state.activePlayer.set(state.initialActive(partySize));
    state.activeOpponent.set(state.initialActive(partySize));
    state.reseed(seed);
  }

  async function fight(): Promise<void> {
    state.phase.set('fight');
    await engine.run();
  }

  describe('single moves', () => {
    beforeEach(() => setup('singles', 1, 'moves'));

    it('a damaging move lowers HP and leaves a log line', async () => {
      spyOn(presenter, 'playMove').and.callThrough();
      await engine.resolver.performMove(moves('flamethrower')[0], P0, O0);
      expect(presenter.playMove).toHaveBeenCalled();
      expect(state.opponentTeam()[0].currentHp).toBeLessThan(300);
      expect(state.log()).not.toBeNull();
    });

    it('Substitute puts the doll up through the presenter callback', async () => {
      await engine.resolver.performMove(moves('substitute')[0], P0, null);
      expect(state.substituteOf(P0)).toBe(75); // a quarter of max HP
      expect(state.playerTeam()[0].currentHp).toBe(225);
    });
  });

  describe('critical hits (Gen 8)', () => {
    beforeEach(() => setup('singles', 1, 'crit'));

    /** An rng that hands out the given values in order (last one repeats). */
    const seq = (...vals: number[]) => {
      let i = 0;
      return () => vals[Math.min(i++, vals.length - 1)];
    };
    const logKeys = (l: unknown): string[] =>
      l == null
        ? []
        : Array.isArray((l as { join?: unknown[] }).join)
          ? (l as { join: unknown[] }).join.flatMap(logKeys)
          : [(l as { key: string }).key];

    it('a crit roll of the Gen 8 table (1/24 at stage 0) produces a crit line and 1.5× damage', async () => {
      const tackle = moves('tackle')[0]; // weak enough that the 300 HP foe survives both hits
      const foe = () => state.opponentTeam()[0];

      // rng order per damaging hit: accuracy, crit roll, damage roll
      state.rng = seq(0.99, 0.0, 0.999); // 0.0 × 24 < 1 → crit, max damage roll
      await engine.resolver.performMove(tackle, P0, O0);
      const critDealt = 300 - foe().currentHp;
      expect(logKeys(state.log())).toContain('battle.log.crit');

      state.patchSlot(O0, { currentHp: 300 });
      state.rng = seq(0.99, 0.99, 0.999); // 0.99 × 24 ≥ 1 → no crit
      await engine.resolver.performMove(tackle, P0, O0);
      const normalDealt = 300 - foe().currentHp;
      expect(logKeys(state.log())).not.toContain('battle.log.crit');

      const expected = (crit: boolean) =>
        calc.calculateDamage(state.playerTeam()[0], foe(), tackle, { crit }, 1);
      expect(normalDealt).toBe(expected(false));
      expect(critDealt).toBe(expected(true));
      expect(critDealt).toBeGreaterThan(normalDealt);
    });

    it('Focus Energy adds two crit stages (1/2, Gen 6+) until the user leaves the field; using it twice fails', async () => {
      await engine.resolver.performMove(moves('focusenergy')[0], P0, null);
      expect(state.focusEnergy.has('p0')).toBeTrue();
      expect(logKeys(state.log())).toContain('battle.log.focusEnergy');

      // ratio 3 → 1/2: 0.3 × 2 < 1 crits; at only +1 stage (1/8) it would not (0.3 × 8 ≥ 1)
      state.rng = seq(0.99, 0.3, 0.999);
      await engine.resolver.performMove(moves('tackle')[0], P0, O0);
      expect(logKeys(state.log())).toContain('battle.log.crit');

      await engine.resolver.performMove(moves('focusenergy')[0], P0, null);
      expect(logKeys(state.log())).toContain('battle.log.failed');
    });

    it('Scope Lens adds a crit stage for the holder', async () => {
      state.patchSlot(P0, { item: 'scopelens' });
      state.rng = seq(0.99, 0.1, 0.999); // ratio 2 → 0.1 × 8 < 1 → crit
      await engine.resolver.performMove(moves('tackle')[0], P0, O0);
      expect(logKeys(state.log())).toContain('battle.log.crit');
    });

    it('a high-crit move (Slash, ratio 2) crits at 1/8 without any bonus', async () => {
      state.rng = seq(0.99, 0.12, 0.999); // 0.12 × 8 < 1 → crit
      await engine.resolver.performMove(moves('slash')[0], P0, O0);
      expect(logKeys(state.log())).toContain('battle.log.crit');
    });
  });

  describe('whole battles (AI on both sides)', () => {
    it('a singles battle runs to a result, the NPC sending in replacements', async () => {
      setup('singles', 3, 'singles-1');
      await fight();
      expect(state.phase()).toBe('result');
      expect(state.outcome()).toBe('win'); // Fire / Flying beats Grass / Poison
      expect(state.opponentTeam().every((p) => p.currentHp <= 0)).toBeTrue();
    });

    it('a doubles battle runs to a result', async () => {
      setup('doubles', 3, 'doubles-1');
      await fight();
      expect(state.phase()).toBe('result');
      expect(state.outcome()).not.toBeNull();
    });

    it('the same seed replays the same battle, log line by log line', async () => {
      const replay = async () => {
        setup('doubles', 3, 'replay');
        const lines: string[] = [];
        const set = state.log.set.bind(state.log);
        spyOn(state.log, 'set').and.callFake((l) => {
          lines.push(JSON.stringify(l));
          set(l);
        });
        await fight();
        return { lines, hp: state.playerTeam().map((p) => p.currentHp) };
      };
      const first = await replay();
      const second = await replay();
      expect(first.lines.length).toBeGreaterThan(5);
      expect(second).toEqual(first);
    });

    it('an invalid command falls back to the AI instead of being played', async () => {
      setup('singles', 3, 'cheat');
      player = {
        chooseCommands: async (reqs) => {
          const cmds: (Command | null)[] = [];
          for (const r of reqs) cmds[r.slot.pos] = { kind: 'move', move: moves('hyperbeam')[0], target: null };
          return cmds;
        },
        chooseReplacement: async (_s, o) => o[0],
        chooseBatonTaker: async (_s, o) => o[0],
        choosePivotTaker: async (_s, o) => o[0],
      };
      const performed = spyOn(engine.resolver, 'performMove').and.callThrough();
      await fight();
      expect(state.phase()).toBe('result');
      expect(performed.calls.allArgs().some(([m]) => m.showdownId === 'hyperbeam')).toBeFalse();
    });

    it('a forfeit ends the battle while a side is still choosing', async () => {
      setup('singles', 1, 'forfeit');
      player = {
        chooseCommands: () => new Promise(() => {}), // the player never answers
        chooseReplacement: async (_s, o) => o[0],
        chooseBatonTaker: async (_s, o) => o[0],
        choosePivotTaker: async (_s, o) => o[0],
      };
      void fight();
      await Promise.resolve();
      engine.forfeit();
      expect(state.phase()).toBe('result');
      expect(state.outcome()).toBe('loss');
    });
  });

  describe('switching', () => {
    const raised: Boosts = { ...freshBoosts(), atk: 2, spe: 1 };

    it('Baton Pass hands stat stages and the Substitute to the picked reserve', async () => {
      setup('singles', 3, 'baton');
      const scripted = new ScriptedPlayer([], (o) => o[o.length - 1]);
      player = scripted;
      state.patchSlot(P0, { boosts: raised });
      state.setSubstitute(P0, 75);

      await engine.resolver.performMove(moves('batonpass')[0], P0, null);
      await engine.switchOutsAfterMove();

      expect(scripted.picks).toEqual([{ kind: 'baton', slot: P0, options: [1, 2] }]);
      expect(state.activePlayer()[0]).toBe(2);
      expect(state.playerTeam()[2].boosts).toEqual(raised);
      expect(state.substituteOf(P0)).toBe(75);
      expect(state.playerTeam()[0].boosts).toEqual(freshBoosts()); // the passer lost its stages
    });

    it('Baton Pass fails without a reserve', async () => {
      setup('singles', 1, 'baton-alone');
      await engine.resolver.performMove(moves('batonpass')[0], P0, null);
      await engine.switchOutsAfterMove();
      expect(state.activePlayer()[0]).toBe(0);
      expect(state.log()).toEqual(jasmine.objectContaining({ key: 'battle.log.failed' }));
    });

    it('Whirlwind drags in a reserve and the blown-out Pokémon loses its stages', async () => {
      setup('singles', 3, 'whirlwind');
      state.patchSlot(O0, { boosts: raised });
      await engine.resolver.performMove(moves('whirlwind')[0], P0, O0);
      await engine.switchOutsAfterMove();
      expect(state.activeOpponent()[0]).not.toBe(0);
      expect(state.opponentTeam()[0].boosts).toEqual(freshBoosts());
    });

    it('Whirlwind does nothing without a reserve', async () => {
      setup('singles', 1, 'whirlwind-alone');
      await engine.resolver.performMove(moves('whirlwind')[0], P0, O0);
      await engine.switchOutsAfterMove();
      expect(state.activeOpponent()[0]).toBe(0);
    });

    it('doubles: two positions switching to the same reserve - only the first switch counts', async () => {
      setup('doubles', 4, 'double-switch');
      player = new ScriptedPlayer([() => ({ kind: 'switch', to: 2 })]);
      const switched = spyOn(engine, 'switchSlot').and.callThrough();
      await fight();
      const playerSwitches = switched.calls.allArgs().filter(([slot]) => slot.side === 'player');
      expect(playerSwitches.length).toBe(1);
      expect(playerSwitches[0][1]).toBe(2);
    });

    it('doubles: fainted positions are refilled from the bench, an invalid pick falls back to the first reserve', async () => {
      setup('doubles', 4, 'replace');
      // The player's mons all stand at 1 HP, and the foe's are made bulky:
      // the loss is then certain whatever the rng stream decides (it shifts
      // legitimately when secondary rolls change), so the test pins the
      // refill flow instead of a lucky battle outcome.
      state.playerTeam.update((t) => t.map((p) => ({ ...p, currentHp: 1 })));
      state.opponentTeam.update((t) => t.map((p) => ({ ...p, maxHp: 3000, currentHp: 3000 })));
      const scripted = new ScriptedPlayer([], () => 99); // not on the bench
      player = scripted;
      const sentIn = spyOn(engine, 'sendIn').and.callThrough();
      await fight();

      expect(state.outcome()).toBe('loss');
      const replacements = scripted.picks.filter((p) => p.kind === 'replace');
      expect(replacements.length).toBe(2); // the two reserves
      const playerSendIns = sentIn.calls.allArgs().filter(([slot]) => slot.side === 'player');
      expect(playerSendIns.map(([, idx]) => idx)).toEqual(replacements.map((p) => p.options[0]));
      for (const p of replacements) expect(p.options.every((i) => i >= 2)).toBeTrue(); // only reserves offered
    });
  });

  describe('move restrictions', () => {
    /** Bulky Pokémon on both sides, so a battle lasts a few turns. */
    const bulkUp = () => {
      const bulky = (t: BattlePokemon[]) => t.map((p) => ({ ...p, maxHp: 3000, currentHp: 3000 }));
      state.playerTeam.update(bulky);
      state.opponentTeam.update(bulky);
    };
    const playerMovesUsed = (spy: jasmine.Spy) =>
      spy.calls.allArgs().filter(([, user]) => user.side === 'player').map(([m]) => m.showdownId as string);

    it('a used move costs one PP, offered with the next request; the NPC has no PP count', async () => {
      setup('singles', 1, 'pp');
      bulkUp();
      const scripted = new ScriptedPlayer([useMove('flamethrower'), useMove('flamethrower')]);
      player = scripted;
      await fight();
      const max = calc.maxPp(moves('flamethrower')[0]);
      const ppOf = (turn: number) => scripted.requests[turn][0].moves.find((o) => o.move.showdownId === 'flamethrower')!.pp;
      expect(ppOf(0)).toBe(max);
      expect(ppOf(1)).toBe(max - 1);
      expect(ppOf(2)).toBe(max - 2);
      expect(Object.keys(state.movePp()).every((k) => /^\d+:/.test(k))).toBeTrue(); // player keys only
    });

    it('a move without PP is rejected and the AI plays another one', async () => {
      setup('singles', 1, 'no-pp');
      state.movePp.set({ '0:flamethrower': 0 });
      player = new ScriptedPlayer([useMove('flamethrower'), useMove('flamethrower'), useMove('flamethrower')]);
      const performed = spyOn(engine.resolver, 'performMove').and.callThrough();
      await fight();
      const used = playerMovesUsed(performed);
      expect(used.length).toBeGreaterThan(0);
      expect(used).not.toContain('flamethrower');
    });

    it('a Choice item locks the holder into its first move until it switches out', async () => {
      setup('singles', 1, 'choice');
      bulkUp();
      state.patchSlot(P0, { item: 'choicescarf' });
      const scripted = new ScriptedPlayer([useMove('flamethrower'), useMove('airslash')]);
      player = scripted;
      const performed = spyOn(engine.resolver, 'performMove').and.callThrough();
      await fight();
      const airslash = scripted.requests[1][0].moves.find((o) => o.move.showdownId === 'airslash')!;
      expect(airslash.locked).toBe('battle.lock.choiceItem');
      expect(playerMovesUsed(performed)).not.toContain('airslash');
    });
  });
});
