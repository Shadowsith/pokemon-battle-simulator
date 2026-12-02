import { MOVE_LIBRARY, Move } from '../../models/move.model';
import { BattlePokemon, freshBoosts, freshStatus } from '../../models/pokemon.model';
import { DamageCalcService } from '../../services/damage-calc.service';
import { StatChangeService } from '../../services/stat-change.service';
import { StatusService } from '../../services/status.service';
import { Slot } from '../battle-format';
import { BattleEngine } from './battle-engine';
import { BattleState } from './battle-state';
import { Command, CommandRequest, SideController } from './controller';
import { NpcController } from './npc-controller';
import { HeadlessPresenter } from './presenter';

const moves = (...ids: string[]): Move[] => ids.map((id) => MOVE_LIBRARY.find((m) => m.showdownId === id)!);

function mon(dexId: number, types: string[], hp = 300): BattlePokemon {
  return { dexId, name: `#${dexId}`, maxHp: hp, currentHp: hp, types, status: freshStatus(), boosts: freshBoosts() };
}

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
      };
      void fight();
      await Promise.resolve();
      engine.forfeit();
      expect(state.phase()).toBe('result');
      expect(state.outcome()).toBe('loss');
    });
  });
});
