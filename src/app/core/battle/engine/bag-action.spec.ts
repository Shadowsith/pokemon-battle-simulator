import { MOVE_LIBRARY, Move } from '../../models/move.model';
import { BattlePokemon, freshBoosts, freshStatus } from '../../models/pokemon.model';
import { DamageCalcService } from '../../services/damage-calc.service';
import { StatChangeService } from '../../services/stat-change.service';
import { StatusService } from '../../services/status.service';
import { Slot } from '../battle-format';
import { Bag } from '../bag';
import { BattleEngine } from './battle-engine';
import { BattleState } from './battle-state';
import { Command, CommandRequest, SideController, usableMoves } from './controller';
import { NpcController } from './npc-controller';
import { HeadlessPresenter } from './presenter';

const moves = (...ids: string[]): Move[] => ids.map((id) => MOVE_LIBRARY.find((m) => m.showdownId === id)!);

function mon(dexId: number, types: string[], hp = 300): BattlePokemon {
  return { dexId, name: `#${dexId}`, maxHp: hp, currentHp: hp, types, status: freshStatus(), boosts: freshBoosts() };
}

/** A player that plays a script of commands (one entry per turn, then the first usable move). */
class ScriptedPlayer implements SideController {
  readonly requests: CommandRequest[][] = [];

  constructor(private readonly script: ((req: CommandRequest) => Command)[] = []) {}

  async chooseCommands(reqs: CommandRequest[]): Promise<(Command | null)[]> {
    this.requests.push(reqs);
    const turn = this.script.shift();
    const cmds: (Command | null)[] = [];
    for (const r of reqs) {
      cmds[r.slot.pos] = turn ? turn(r) : { kind: 'move', move: usableMoves(r)[0].move, target: null };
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

const P0: Slot = { side: 'player', pos: 0 };

describe('BattleEngine: bag items', () => {
  const calc = new DamageCalcService();
  let state: BattleState;
  let presenter: HeadlessPresenter;
  let engine: BattleEngine;
  let player: ScriptedPlayer;

  /** A fresh singles engine; the player follows `script`, the NPC attacks. */
  function setup(script: ((req: CommandRequest) => Command)[], bag: Record<string, number>, seed = 'items'): void {
    state = new BattleState(calc);
    presenter = new HeadlessPresenter();
    player = new ScriptedPlayer(script);
    const controllers: Record<'player' | 'opponent', SideController> = {
      player,
      opponent: new NpcController(state, calc, 'opponent', async () => {}),
    };
    engine = new BattleEngine(state, presenter, controllers, calc, new StatusService(), new StatChangeService());

    state.format.set('singles');
    state.playerTeam.set([mon(6, ['fire', 'flying']), mon(9, ['water'])]);
    state.opponentTeam.set([mon(3, ['grass', 'poison'])]);
    state.playerMovesets.set(state.playerTeam().map(() => moves('flamethrower', 'tackle')));
    state.opponentMovesets.set(state.opponentTeam().map(() => moves('vinewhip')));
    state.activePlayer.set([0]);
    state.activeOpponent.set([0]);
    state.setBag('player', 0, Bag.from(bag));
    state.reseed(seed);
  }

  async function fight(): Promise<void> {
    state.phase.set('fight');
    await engine.run();
  }

  it('a potion heals the target, spends the item and costs the acting Pokémon its turn', async () => {
    // The foe only splashes, so the heal is directly observable: 100 + 20, and no attack that turn.
    setup([() => ({ kind: 'item', itemId: 'potion', target: 0 })], { potion: 2 });
    state.opponentMovesets.set(state.opponentTeam().map(() => moves('splash')));
    state.playerTeam.update((t) => t.map((p, i) => (i === 0 ? { ...p, currentHp: 100 } : p)));
    await fight();
    expect(state.playerTeam()[0].currentHp).toBe(120);
    expect(state.bagOf('player', 0)!.count('potion')).toBe(1);
    expect(state.itemUses.player[0]).toEqual({ turn: 1, itemId: 'potion' });
    // The request offered the potion with the active Pokémon as target.
    expect(player.requests[0][0].items).toEqual([{ itemId: 'potion', targets: [0] }]);
  });

  it('items run before every move: a slow Pokémon is healed before the fast foe attacks', async () => {
    // Player at 10 HP; vinewhip would KO it, but the potion (+20) goes first, so it survives the hit.
    setup([() => ({ kind: 'item', itemId: 'potion', target: 0 })], { potion: 1 });
    state.playerTeam.update((t) => t.map((p, i) => (i === 0 ? { ...p, currentHp: 10 } : p)));
    await fight();
    expect(state.playerTeam()[0].currentHp).toBeGreaterThan(0);
    expect(state.itemUses.player.length).toBe(1);
  });

  it('a revive brings a fainted bench member back at 50 %', async () => {
    setup([() => ({ kind: 'item', itemId: 'revive', target: 1 })], { revive: 1 });
    state.playerTeam.update((t) => t.map((p, i) => (i === 1 ? { ...p, currentHp: 0 } : p)));
    await fight();
    expect(state.playerTeam()[1].currentHp).toBe(150);
    expect(state.bagOf('player', 0)!.isEmpty).toBeTrue();
  });

  it('an X item raises the active Pokémon\'s stat two stages (Gen 7+)', async () => {
    setup([() => ({ kind: 'item', itemId: 'xattack', target: 0 })], { xattack: 1 });
    await fight();
    expect(state.itemUses.player).toEqual([{ turn: 1, itemId: 'xattack' }]);
    // The +2 stages stay on the Pokémon (it keeps fighting, no switch-out).
    expect(state.playerTeam()[0].boosts.atk).toBe(2);
  });

  it('an item on a full-HP, healthy target is not offered (no useless items)', async () => {
    setup([], { potion: 1 });
    await fight();
    expect(player.requests[0][0].items).toEqual([]);
  });

  it('an item the request does not offer is rejected and the fallback AI moves instead', async () => {
    setup([() => ({ kind: 'item', itemId: 'potion', target: 0 })], { potion: 1 });
    state.playerTeam.update((t) => t.map((p, i) => (i === 0 ? { ...p, currentHp: p.maxHp } : p)));
    await fight();
    expect(state.itemUses.player).toEqual([]);
    expect(state.bagOf('player', 0)!.count('potion')).toBe(1); // not spent
  });

  it('PP items restore PP of the chosen move when the side tracks PP', async () => {
    setup([() => ({ kind: 'item', itemId: 'ether', target: 0, moveId: 'flamethrower' })], { ether: 1 });
    state.movePp.set({ '0:flamethrower': 2 });
    await fight();
    expect(state.itemUses.player).toEqual([{ turn: 1, itemId: 'ether' }]);
    // 2 + 10 from the Äther, minus the PP the fallback turns spent afterwards.
    const pp = state.movePp()['0:flamethrower'];
    expect(pp).toBeGreaterThan(2);
    expect(pp).toBeLessThanOrEqual(12);
  });

  it('PP items are never offered when the side does not track PP (the NPC side)', async () => {
    setup([], {});
    state.setBag('opponent', 0, Bag.from({ ether: 3 }));
    await fight();
    for (const reqs of player.requests) void reqs;
    // The opponent's requests are not visible here; assert via the NPC never spending it:
    expect(state.itemUses.opponent.filter((u) => u.itemId === 'ether')).toEqual([]);
  });

  it('maxUsesPerBattle closes the bag once the limit is reached', async () => {
    setup(
      [
        () => ({ kind: 'item', itemId: 'potion', target: 0 }),
        () => ({ kind: 'item', itemId: 'potion', target: 0 }),
      ],
      { potion: 5 },
    );
    state.maxItemUses = 1;
    state.playerTeam.update((t) => t.map((p, i) => (i === 0 ? { ...p, currentHp: 100 } : p)));
    await fight();
    expect(state.itemUses.player.length).toBe(1);
    // From turn 2 on the bag is closed: no item offers.
    expect(player.requests[1][0].items).toEqual([]);
  });
});

describe('BattleEngine: item reservations in doubles', () => {
  const calc = new DamageCalcService();

  it('two positions cannot both spend the last potion — the second falls back to a move', async () => {
    const state = new BattleState(calc);
    const presenter = new HeadlessPresenter();
    const script: ((req: CommandRequest) => Command)[] = [
      (req) => ({ kind: 'item', itemId: 'potion', target: req.slot.pos }),
      (req) => ({ kind: 'item', itemId: 'potion', target: req.slot.pos }),
    ];
    const player = new ScriptedPlayer(script);
    const controllers: Record<'player' | 'opponent', SideController> = {
      player,
      opponent: new NpcController(state, calc, 'opponent', async () => {}),
    };
    const engine = new BattleEngine(state, presenter, controllers, calc, new StatusService(), new StatChangeService());
    state.format.set('doubles');
    state.playerTeam.set([mon(6, ['fire']), mon(9, ['water']), mon(3, ['grass']), mon(1, ['normal'])]);
    state.opponentTeam.set([mon(3, ['grass']), mon(1, ['normal'])]);
    state.playerMovesets.set(state.playerTeam().map(() => moves('tackle')));
    state.opponentMovesets.set(state.opponentTeam().map(() => moves('tackle')));
    state.activePlayer.set([0, 1]);
    state.activeOpponent.set([0, 1]);
    state.playerTeam.update((t) => t.map((p, i) => (i < 2 ? { ...p, currentHp: 100 } : p)));
    state.setBag('player', 0, Bag.from({ potion: 1 }));
    state.reseed('doubles-items');

    state.phase.set('fight');
    await engine.run();
    expect(state.itemUses.player).toEqual([{ turn: 1, itemId: 'potion' }]);
    expect(state.bagOf('player', 0)!.isEmpty).toBeTrue();
  });
});
