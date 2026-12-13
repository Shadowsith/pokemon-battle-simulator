import { MOVE_LIBRARY, Move } from '../../models/move.model';
import { BattlePokemon, freshBoosts, freshStatus } from '../../models/pokemon.model';
import { DamageCalcService } from '../../services/damage-calc.service';
import { StatChangeService } from '../../services/stat-change.service';
import { StatusService } from '../../services/status.service';
import { Side, Slot, SlotPos } from '../battle-format';
import { L } from '../log-line';
import { BattleEngine } from './battle-engine';
import { BattleState } from './battle-state';
import { BroadcastPresenter } from './broadcast-presenter';
import { Command, CommandRequest, SideController, usableMoves } from './controller';
import { EventPlayer } from './event-player';
import { BattleEvent, WireAnswer, WireRequest } from './events';
import { NpcController } from './npc-controller';
import { Perspective } from './perspective';
import { HeadlessPresenter } from './presenter';
import { RemoteController, answerRequest } from './remote-controller';
import { SplitController } from './split-controller';

const moveFor = (id: string): Move | undefined => MOVE_LIBRARY.find((m) => m.showdownId === id);
const moves = (...ids: string[]): Move[] => ids.map((id) => moveFor(id)!);
const wire = <T>(x: T): T => JSON.parse(JSON.stringify(x));

function mon(dexId: number, types: string[], hp = 300): BattlePokemon {
  return { dexId, name: `#${dexId}`, maxHp: hp, currentHp: hp, types, status: freshStatus(), boosts: freshBoosts() };
}

/** Host's three (position 0) then the guest's three (position 1). */
const COOP_PARTY = () => [
  mon(6, ['fire', 'flying']),
  mon(9, ['water']),
  mon(130, ['water', 'flying']),
  mon(3, ['grass', 'poison']),
  mon(65, ['psychic']),
  mon(143, ['normal']),
];
const COOP_OWNERS: SlotPos[] = [0, 0, 0, 1, 1, 1];
const NPC_PARTY = () => Array.from({ length: 6 }, () => mon(76, ['rock', 'ground'], 260));

/** Answers with the first usable move and records what it was asked. */
class RecordingPlayer implements SideController {
  readonly asked: Slot[] = [];
  readonly picks: { slot: Slot; options: number[] }[] = [];

  async chooseCommands(reqs: CommandRequest[]): Promise<(Command | null)[]> {
    const cmds: (Command | null)[] = [];
    for (const r of reqs) {
      this.asked.push(r.slot);
      cmds[r.slot.pos] = { kind: 'move', move: usableMoves(r)[0].move, target: null };
    }
    return cmds;
  }

  async chooseReplacement(slot: Slot, options: number[]): Promise<number> {
    this.picks.push({ slot, options });
    return options[0];
  }

  async chooseBatonTaker(slot: Slot, options: number[]): Promise<number> {
    this.picks.push({ slot, options });
    return options[0];
  }

  async choosePivotTaker(slot: Slot, options: number[]): Promise<number> {
    this.picks.push({ slot, options });
    return options[0];
  }
}

function coopState(calc: DamageCalcService): BattleState {
  const s = new BattleState(calc);
  s.format.set('doubles');
  s.playerTeam.set(COOP_PARTY());
  s.playerMovesets.set(s.playerTeam().map(() => moves('tackle', 'quickattack')));
  s.owners = { player: [...COOP_OWNERS], opponent: null };
  s.opponentTeam.set(NPC_PARTY());
  s.opponentMovesets.set(s.opponentTeam().map(() => moves('rockthrow', 'earthquake')));
  s.activePlayer.set(s.initialActive(6, s.owners.player));
  s.activeOpponent.set(s.initialActive(6));
  return s;
}

describe('multi battle ownership (coop)', () => {
  const calc = new DamageCalcService();

  it('each position leads with, and may only switch to, its owner\'s Pokémon', () => {
    const s = coopState(calc);
    expect(s.activePlayer()).toEqual([0, 3]);
    expect(s.bench('player', 0)).toEqual([1, 2]);
    expect(s.bench('player', 1)).toEqual([4, 5]);
    expect(s.bench('player')).toEqual([1, 2, 4, 5]);
    expect(s.ownedBy('player', 1, 2)).toBeFalse();
    expect(s.ownedBy('opponent', 1, 2)).toBeTrue(); // one trainer runs the NPC side
  });

  it('a position stays empty once its owner is out, even with the partner\'s bench left', () => {
    const s = coopState(calc);
    s.playerTeam.update((t) => t.map((p, i) => (i >= 4 ? { ...p, currentHp: 0 } : p)));
    expect(s.bench('player', 1)).toEqual([]);
    expect(s.bench('player', 0)).toEqual([1, 2]);
  });

  it('a whole battle only ever puts Pokémon into their owner\'s position', async () => {
    const s = coopState(calc);
    s.reseed('coop-owners');
    const players = [new RecordingPlayer(), new RecordingPlayer()];
    const engine = new BattleEngine(
      s,
      new HeadlessPresenter(),
      { player: new SplitController(players), opponent: new NpcController(s, calc, 'opponent', async () => {}) },
      calc,
      new StatusService(),
      new StatChangeService(),
    );
    const placed: { side: Side; pos: SlotPos; idx: number }[] = [];
    const setActive = s.setActive.bind(s);
    spyOn(s, 'setActive').and.callFake((side: Side, pos: SlotPos, idx: number) => {
      placed.push({ side, pos, idx });
      setActive(side, pos, idx);
    });
    s.phase.set('fight');
    await engine.run();

    expect(s.phase()).toBe('result');
    for (const p of placed.filter((x) => x.side === 'player')) expect(COOP_OWNERS[p.idx]).toBe(p.pos);
    // Each trainer is asked for their own position only, and offered only their own reserves.
    players.forEach((player, pos) => {
      expect(player.asked.length).toBeGreaterThan(0);
      expect(player.asked.every((slot) => slot.side === 'player' && slot.pos === pos)).toBeTrue();
      for (const pick of player.picks) {
        expect(pick.slot.pos).toBe(pos as SlotPos);
        expect(pick.options.every((i) => COOP_OWNERS[i] === pos)).toBeTrue();
      }
    });
  });
});

describe('SplitController', () => {
  const req = (pos: SlotPos): CommandRequest => ({
    slot: { side: 'player', pos },
    moves: [{ move: moveFor('tackle')!, pp: 10, locked: null }],
    switches: [],
    items: [],
  });

  it('asks each position\'s owner for its own request and merges the answers by position', async () => {
    const a = new RecordingPlayer();
    const b = new RecordingPlayer();
    const cmds = await new SplitController([a, b]).chooseCommands([req(0), req(1)], true);
    expect(a.asked).toEqual([{ side: 'player', pos: 0 }]);
    expect(b.asked).toEqual([{ side: 'player', pos: 1 }]);
    expect(cmds.length).toBe(2);
    expect(cmds.every((c) => c?.kind === 'move')).toBeTrue();
  });

  it('only asks owners that have a request, and routes picks by slot', async () => {
    const a = new RecordingPlayer();
    const b = new RecordingPlayer();
    const split = new SplitController([a, b]);
    const cmds = await split.chooseCommands([req(1)], false);
    expect(a.asked).toEqual([]);
    expect(cmds[0]).toBeUndefined();
    expect(await split.chooseReplacement({ side: 'player', pos: 1 }, [4, 5])).toBe(4);
    expect(b.picks.length).toBe(1);
    const c = new RecordingPlayer();
    split.replace(1, c);
    await split.chooseBatonTaker({ side: 'player', pos: 1 }, [5]);
    expect(c.picks.length).toBe(1);
  });
});

/**
 * Coop over the wire: the host's engine with the host on position 0 and the
 * guest's RemoteController on position 1 against the NPC; the guest replays
 * the events unmirrored (same side as the host).
 */
describe('coop battle (host engine → guest replay)', () => {
  const calc = new DamageCalcService();
  let host: BattleState;
  let guest: BattleState;
  let engine: BattleEngine;
  let broadcast: BroadcastPresenter;
  let replay: EventPlayer;
  let view: Perspective;
  let remote: RemoteController;
  let split: SplitController;

  function setup(guestController: SideController | 'forfeit'): void {
    host = coopState(calc);
    guest = coopState(calc);
    host.reseed('coop-seed');
    view = new Perspective('player', () => guest.npcName(), () => 'Host');
    replay = new EventPlayer(guest, new HeadlessPresenter(), view, moveFor);
    broadcast = new BroadcastPresenter(host, (e: BattleEvent) => replay.push(wire(e)));
    remote = new RemoteController(
      'player',
      (request: WireRequest) => {
        void (async () => {
          const r = wire(request);
          await replay.played(r.afterSeq);
          const answer: WireAnswer =
            guestController === 'forfeit'
              ? { kind: 'forfeit' }
              : await answerRequest(r, guestController, view, moveFor);
          remote.receive(r.requestId, wire(answer));
        })();
      },
      () => broadcast.settledSeq(),
      () => {
        // What the host's battle flow does when the coop partner gives up.
        engine.forfeit('player');
        host.log.set(L('battle.log.forfeitOther', { npc: 'Gast' }));
        broadcast.flush();
      },
    );
    split = new SplitController([new NpcController(host, calc, 'player', async () => {}), remote]);
    engine = new BattleEngine(
      host,
      broadcast,
      {
        player: split,
        opponent: new NpcController(host, calc, 'opponent', async () => {}),
      },
      calc,
      new StatusService(),
      new StatChangeService(),
    );
  }

  it('the guest decides for position 1 only and sees the same battle, unmirrored', async () => {
    const guestPlayer = new RecordingPlayer();
    setup(guestPlayer);
    host.phase.set('fight');
    guest.phase.set('fight');
    await engine.run();
    broadcast.flush();
    await replay.ended;

    expect(host.phase()).toBe('result');
    expect(guestPlayer.asked.length).toBeGreaterThan(0);
    expect(guestPlayer.asked.every((s) => s.side === 'player' && s.pos === 1)).toBeTrue();
    for (const pick of guestPlayer.picks) expect(pick.options.every((i) => COOP_OWNERS[i] === 1)).toBeTrue();
    expect(guest.playerTeam()).toEqual(host.playerTeam());
    expect(guest.opponentTeam()).toEqual(host.opponentTeam());
    expect(guest.activePlayer()).toEqual(host.activePlayer());
    expect(guest.outcome()).toBe(host.outcome());
    expect(guest.log()).toEqual(host.log());
    // Only the players spend PP, and the guest's Pokémon (party 3-5) did.
    const spent = Object.keys(host.movePp());
    expect(spent.some((k) => /^[345]:/.test(k))).toBeTrue();
    expect(spent.some((k) => k.startsWith('opponent:'))).toBeFalse();
  });

  it('the guest gives up: both lose, each reads who forfeited from their own seat', async () => {
    setup('forfeit');
    host.phase.set('fight');
    guest.phase.set('fight');
    void engine.run();
    await replay.ended;
    expect(host.outcome()).toBe('loss');
    expect(guest.outcome()).toBe('loss');
    expect(host.log()).toEqual(L('battle.log.forfeitOther', { npc: 'Gast' }));
    expect(guest.log()).toEqual(L('battle.log.forfeit'));
  });

  it('the guest drops out while deciding: the AI takes its position and the battle goes on', async () => {
    let asked = 0;
    setup({
      chooseCommands: () => {
        asked++;
        // What the host's battle flow does when the coop partner is lost.
        split.replace(1, new NpcController(host, calc, 'player', async () => {}));
        remote.abandon();
        return new Promise(() => {}); // the guest never answers
      },
      chooseReplacement: () => new Promise(() => {}),
      chooseBatonTaker: () => new Promise(() => {}),
      choosePivotTaker: () => new Promise(() => {}),
    });
    host.phase.set('fight');
    guest.phase.set('fight');
    await engine.run();
    expect(asked).toBe(1);
    expect(host.phase()).toBe('result');
  });
});

describe('Perspective (coop partner)', () => {
  const guest = new Perspective('player', () => 'Rocko', () => 'Host');

  it('tells trainer-bound lines from the guest\'s seat and leaves the rest unmirrored', () => {
    expect(guest.line(L('battle.log.forfeit'))).toEqual(L('battle.log.forfeitOther', { npc: 'Host' }));
    expect(guest.line(L('battle.log.forfeitOther', { npc: 'Gast' }))).toEqual(L('battle.log.forfeit'));
    expect(guest.line(L('battle.log.teamFainted'))).toEqual(L('battle.log.teamFainted'));
    expect(guest.view({ activePlayer: [0, 3], outcome: 'loss' })).toEqual({ activePlayer: [0, 3], outcome: 'loss' });
    expect(guest.view({ log: L('battle.log.forfeit') })).toEqual({
      log: L('battle.log.forfeitOther', { npc: 'Host' }),
    });
  });
});
