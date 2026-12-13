import { MOVE_LIBRARY, Move } from '../../models/move.model';
import { BattlePokemon, freshBoosts, freshStatus } from '../../models/pokemon.model';
import { DamageCalcService } from '../../services/damage-calc.service';
import { StatChangeService } from '../../services/stat-change.service';
import { StatusService } from '../../services/status.service';
import { BattleFormat, Slot } from '../battle-format';
import { Bag } from '../bag';
import { L } from '../log-line';
import { BattleEngine } from './battle-engine';
import { BattleState } from './battle-state';
import { BroadcastPresenter } from './broadcast-presenter';
import { Command, CommandRequest, SideController } from './controller';
import { EventPlayer } from './event-player';
import { BattleEvent, WireAnswer, WireRequest } from './events';
import { viewOf } from './battle-view';
import { NpcController } from './npc-controller';
import { Perspective } from './perspective';
import { BattlePresenter, HeadlessPresenter } from './presenter';
import { RemoteController, answerRequest } from './remote-controller';

const moveFor = (id: string): Move | undefined => MOVE_LIBRARY.find((m) => m.showdownId === id);
const moves = (...ids: string[]): Move[] => ids.map((id) => moveFor(id)!);
/** What the network does to a message: JSON there and back. */
const wire = <T>(x: T): T => JSON.parse(JSON.stringify(x));

function mon(dexId: number, types: string[]): BattlePokemon {
  return { dexId, name: `#${dexId}`, maxHp: 300, currentHp: 300, types, status: freshStatus(), boosts: freshBoosts() };
}

const HOST_PARTY = () => [mon(6, ['fire', 'flying']), mon(9, ['water']), mon(130, ['water', 'flying'])];
const GUEST_PARTY = () => [mon(3, ['grass', 'poison']), mon(65, ['psychic']), mon(143, ['normal'])];
const HOST_MOVES = () => moves('flamethrower', 'airslash');
const GUEST_MOVES = () => moves('sludgebomb', 'psychic');

/**
 * A multiplayer battle without a network: the host's engine shows the
 * battle through a BroadcastPresenter only (as a dedicated server would),
 * the guest replays the events on its own state, and the guest's answers
 * come back through a RemoteController. Messages are JSON round-tripped.
 */
describe('multiplayer battle (host engine → guest replay)', () => {
  const calc = new DamageCalcService();
  let host: BattleState;
  let guest: BattleState;
  let engine: BattleEngine;
  let broadcast: BroadcastPresenter;
  let replay: EventPlayer;
  let view: Perspective;
  let guestPresenter: HeadlessPresenter;

  function setup(format: BattleFormat, guestController: (state: BattleState) => SideController | 'forfeit'): void {
    host = new BattleState(calc);
    guest = new BattleState(calc);
    for (const s of [host, guest]) {
      s.format.set(format);
      s.ppSides = { player: true, opponent: true };
    }
    // The host stands at the bottom of its screen, the guest at the bottom of its own.
    host.playerTeam.set(HOST_PARTY());
    host.opponentTeam.set(GUEST_PARTY());
    host.playerMovesets.set(host.playerTeam().map(HOST_MOVES));
    host.opponentMovesets.set(host.opponentTeam().map(GUEST_MOVES));
    guest.playerTeam.set(GUEST_PARTY());
    guest.opponentTeam.set(HOST_PARTY());
    for (const s of [host, guest]) {
      s.activePlayer.set(s.initialActive(3));
      s.activeOpponent.set(s.initialActive(3));
    }
    host.npcNameOverride.set('Gast');
    guest.npcNameOverride.set('Host');
    host.reseed('mp-seed');

    guestPresenter = new HeadlessPresenter();
    view = new Perspective('opponent', () => guest.npcName());
    replay = new EventPlayer(guest, guestPresenter, view, moveFor);
    broadcast = new BroadcastPresenter(host, (e: BattleEvent) => replay.push(wire(e)));

    const controller = guestController(guest);
    const remote: RemoteController = new RemoteController(
      'opponent',
      (request: WireRequest) => {
        void (async () => {
          const req = wire(request);
          await replay.played(req.afterSeq); // the guest answers once its screen caught up
          const answer: WireAnswer =
            controller === 'forfeit' ? { kind: 'forfeit' } : await answerRequest(req, controller, view, moveFor);
          remote.receive(req.requestId, wire(answer));
        })();
      },
      () => broadcast.settledSeq(),
      () => {
        engine.forfeit('opponent');
        broadcast.flush();
      },
    );
    engine = new BattleEngine(
      host,
      broadcast,
      { player: new NpcController(host, calc, 'player', async () => {}), opponent: remote },
      calc,
      new StatusService(),
      new StatChangeService(),
    );
  }

  async function fight(): Promise<void> {
    host.phase.set('fight');
    guest.phase.set('fight');
    await engine.run();
    broadcast.flush();
    await replay.ended;
  }

  /** The guest's screen shows the host's battle mirrored. */
  function expectMirrored(): void {
    expect(guest.playerTeam()).toEqual(host.opponentTeam());
    expect(guest.opponentTeam()).toEqual(host.playerTeam());
    expect(guest.activePlayer()).toEqual(host.activeOpponent());
    expect(guest.activeOpponent()).toEqual(host.activePlayer());
    expect(guest.phase()).toBe('result');
    expect(guest.outcome()).toBe(host.outcome() === 'win' ? 'loss' : 'win');
    expect(guest.log()).toEqual(view.line(host.log()!));
  }

  it('a singles battle played by the AI on the guest device ends the same on both screens', async () => {
    setup('singles', (s) => new NpcController(s, calc, 'player', async () => {}));
    await fight();
    expect(host.phase()).toBe('result');
    expectMirrored();
  });

  it('doubles: the guest picks targets on its screen, the host applies them to the right slots', async () => {
    const aimRight: SideController = {
      chooseCommands: async (reqs: CommandRequest[]) => {
        const cmds: (Command | null)[] = [];
        // The foe on the guest's right, top of its screen = the host's position 1.
        for (const r of reqs) cmds[r.slot.pos] = { kind: 'move', move: moveFor('sludgebomb')!, target: { side: 'opponent', pos: 1 } };
        return cmds;
      },
      chooseReplacement: async (_s: Slot, o: number[]) => o[0],
      chooseBatonTaker: async (_s: Slot, o: number[]) => o[0],
      choosePivotTaker: async (_s: Slot, o: number[]) => o[0],
    };
    setup('doubles', () => aimRight);
    const performed = spyOn(engine.resolver, 'performMove').and.callThrough();
    await fight();

    const guestMoves = performed.calls.allArgs().filter(([, user]) => user.side === 'opponent');
    // Turn 1, both host Pokémon standing: each guest command lands on the host's position 1.
    // (Later an aim at a fainted Pokémon is invalid and the AI stands in.)
    expect(guestMoves.length).toBeGreaterThan(1);
    for (const [move, , target] of guestMoves.slice(0, 2)) {
      expect(move.showdownId).toBe('sludgebomb');
      expect(target).toEqual({ side: 'player', pos: 1 });
    }
    expect(Object.keys(host.movePp()).some((k) => k.startsWith('opponent:'))).toBeTrue(); // the guest spends PP
    expectMirrored();
  });

  it('the guest gives up: the host wins, the guest reads its own forfeit', async () => {
    setup('singles', () => 'forfeit');
    host.phase.set('fight');
    guest.phase.set('fight');
    void engine.run();
    await replay.ended;
    expect(host.outcome()).toBe('win');
    expect(host.log()).toEqual(L('battle.log.forfeitOther', { npc: 'Gast' }));
    expect(guest.outcome()).toBe('loss');
    expect(guest.log()).toEqual(L('battle.log.forfeit'));
  });

  it('the guest uses a bag item: the host applies it, the guest replays useItem and sees the bag count drop', async () => {
    let usedItem = false;
    const withPotion: SideController = {
      chooseCommands: async (reqs: CommandRequest[]) => {
        const cmds: (Command | null)[] = [];
        for (const r of reqs) {
          cmds[r.slot.pos] =
            !usedItem && r.items.some((o) => o.itemId === 'potion')
              ? { kind: 'item', itemId: 'potion', target: r.items.find((o) => o.itemId === 'potion')!.targets[0] }
              : { kind: 'move', move: r.moves[0].move, target: null };
        }
        usedItem = true;
        return cmds;
      },
      chooseReplacement: async (_s: Slot, o: number[]) => o[0],
      chooseBatonTaker: async (_s: Slot, o: number[]) => o[0],
      choosePivotTaker: async (_s: Slot, o: number[]) => o[0],
    };
    setup('singles', () => withPotion);
    host.setBag('opponent', 0, Bag.from({ potion: 2 }));
    host.opponentTeam.update((t) => t.map((p, i) => (i === 0 ? { ...p, currentHp: 100 } : p)));
    const itemCalls: [string, Slot | null][] = [];
    (guestPresenter as BattlePresenter).useItem = async (item: string, slot: Slot | null) => {
      itemCalls.push([item, slot]);
    };
    await fight();

    // The host spent one potion on its opponent's first Pokémon (the guest's active).
    expect(host.bagOf('opponent', 0)!.count('potion')).toBe(1);
    expect(host.itemUses.opponent).toEqual([{ turn: 1, itemId: 'potion' }]);
    // The guest replayed the useItem call, slot mirrored to its own side.
    expect(itemCalls).toEqual([['potion', { side: 'player', pos: 0 }]]);
    // The bag counts travel in the view: the guest's menu shows the same remaining count.
    expect(guest.bagOf('player', 0)!.count('potion')).toBe(1);
    expectMirrored();
  });

  it('the guest cannot use an item the host did not offer', async () => {
    const cheater: SideController = {
      chooseCommands: async (reqs: CommandRequest[]) =>
        reqs.map((r) => ({ kind: 'item' as const, itemId: 'maxrevive', target: 0 })),
      chooseReplacement: async (_s: Slot, o: number[]) => o[0],
      chooseBatonTaker: async (_s: Slot, o: number[]) => o[0],
      choosePivotTaker: async (_s: Slot, o: number[]) => o[0],
    };
    setup('singles', () => cheater);
    host.setBag('opponent', 0, Bag.from({ potion: 2 }));
    await fight();
    // maxrevive was never offered: the command is invalid, the fallback AI moved instead.
    expect(host.itemUses.opponent).toEqual([]);
    expect(host.bagOf('opponent', 0)!.count('potion')).toBe(2);
    expectMirrored();
  });

  it('the guest replays each presenter call, on its own side of the screen', async () => {
    setup('singles', (s) => new NpcController(s, calc, 'player', async () => {}));
    const sentOut: Slot[] = [];
    (guestPresenter as BattlePresenter).sendOut = async (slot: Slot) => void sentOut.push(slot);
    await fight();
    // The intro sends out the host engine's opponent first: that is the guest, at the bottom of its own screen.
    expect(sentOut.slice(0, 2)).toEqual([
      { side: 'player', pos: 0 },
      { side: 'opponent', pos: 0 },
    ]);
  });
});

describe('Perspective', () => {
  const guest = new Perspective('opponent', () => 'Host');

  it('tells side-bound lines from the other side', () => {
    expect(guest.line(L('battle.log.goAlone', { name: { species: 6 } }))).toEqual(
      L('battle.log.sendOutNpc', { npc: 'Host', names: { species: 6 } }),
    );
    expect(guest.line(L('battle.log.npcFainted', { npc: 'Gast' }))).toEqual(L('battle.log.teamFainted'));
    expect(guest.line({ join: [L('battle.log.failed'), L('battle.log.teamPlayer')] })).toEqual({
      join: [L('battle.log.failed'), L('battle.log.teamOpponent')],
    });
  });

  it('mirrors nested lines and leaves neutral ones alone', () => {
    const line = L('battle.log.lockedUse', { name: { species: 3 }, reason: L('battle.log.teamOpponent') });
    expect(guest.line(line)).toEqual(
      L('battle.log.lockedUse', { name: { species: 3 }, reason: L('battle.log.teamPlayer') }),
    );
    expect(new Perspective('player', () => 'Gast').line(L('battle.log.goAlone'))).toEqual(L('battle.log.goAlone'));
  });

  it('mirrors a view patch: parties, substitutes, bags and the outcome', () => {
    const patch = guest.view({
      activePlayer: [0],
      substitutes: { p0: 75 },
      bags: { p0: { potion: 2 }, o1: { revive: 1 } },
      outcome: 'win',
    });
    expect(patch).toEqual({
      activeOpponent: [0],
      substitutes: { o0: 75 },
      bags: { o0: { potion: 2 }, p1: { revive: 1 } },
      outcome: 'loss',
    });
  });

  it('mirrors the item-use log lines (self ↔ trainer)', () => {
    const item = { item: 'hyperpotion' };
    expect(guest.line(L('battle.log.bag.useSelf', { item }))).toEqual(
      L('battle.log.bag.useNpc', { npc: 'Host', item }),
    );
    expect(guest.line(L('battle.log.bag.useNpc', { npc: 'Gast', item }))).toEqual(
      L('battle.log.bag.useSelf', { item }),
    );
  });
});

describe('viewOf (the wire view)', () => {
  it('strips natures from both parties: they are hidden information for guests', () => {
    const calc = new DamageCalcService();
    const state = new BattleState(calc);
    state.playerTeam.set([{ ...mon(6, ['fire']), nature: 'adamant' }]);
    state.opponentTeam.set([{ ...mon(9, ['water']), nature: 'timid' }]);
    const view = viewOf(state);
    expect(JSON.stringify(view)).not.toContain('nature');
    expect('nature' in view.playerTeam[0]).toBe(false);
    expect('nature' in view.opponentTeam[0]).toBe(false);
    // The engine's own state keeps them.
    expect(state.playerTeam()[0].nature).toBe('adamant');
    expect(state.opponentTeam()[0].nature).toBe('timid');
  });
});

describe('BroadcastPresenter.settledSeq', () => {
  it('sends a change made after the last call before a question goes out', async () => {
    const state = new BattleState(new DamageCalcService());
    const sent: BattleEvent[] = [];
    const broadcast = new BroadcastPresenter(state, (e) => sent.push(e));
    await broadcast.wait(10);
    expect(broadcast.settledSeq()).toBe(1); // nothing new: no extra event
    state.log.set(L('battle.log.failed')); // e.g. an end-of-turn line with no call after it
    expect(broadcast.settledSeq()).toBe(2);
    expect(sent.at(-1)).toEqual({ seq: 2, call: null, patch: { log: L('battle.log.failed') } });
  });
});
