import { MOVE_LIBRARY, Move } from '../models/move.model';
import { BattlePokemon, freshBoosts, freshStatus } from '../models/pokemon.model';
import { TeamPokemon } from '../models/team.model';
import { DamageCalcService } from '../services/damage-calc.service';
import { StatChangeService } from '../services/stat-change.service';
import { StatusService } from '../services/status.service';
import { Side, Slot, SlotPos } from '../battle/battle-format';
import { background } from '../battle/battle-background';
import { BattleEngine } from '../battle/engine/battle-engine';
import { BattleState } from '../battle/engine/battle-state';
import { Command, CommandRequest, SideController, usableMoves } from '../battle/engine/controller';
import { EngineConfig, WireAnswer, WireRequest, slotFromRef } from '../battle/engine/events';
import { HeadlessPresenter } from '../battle/engine/presenter';
import { buildStartConfig, seatsOnSide, teamName } from './start-config';
import { TeamSeats, setTeamParties } from './team-seats';

const moveFor = (id: string): Move | undefined => MOVE_LIBRARY.find((m) => m.showdownId === id);

function teamMon(speciesNum: number, speciesId: string, types: string[]): TeamPokemon {
  return { speciesNum, speciesId, name: speciesId, types, moves: ['tackle', 'quickattack'] };
}

/** Four players' teams: four Pokémon each, so the multi battle cut to three shows. */
const TEAM = (): TeamPokemon[] => [
  teamMon(6, 'charizard', ['fire', 'flying']),
  teamMon(9, 'blastoise', ['water']),
  teamMon(3, 'venusaur', ['grass', 'poison']),
  teamMon(25, 'pikachu', ['electric']),
];

function config(seatNos: number[]): EngineConfig {
  return buildStartConfig({
    sessionId: 's',
    mode: 'pvp-2v2',
    format: 'doubles',
    turnSeconds: 0,
    extras: { background: background('elite-four', 'day') },
    seats: seatNos.map((seat) => ({ seat, name: `P${seat}`, avatarId: 'red', team: TEAM() })),
  });
}

function mon(t: TeamPokemon, hp = 200): BattlePokemon {
  return { dexId: t.speciesNum, name: t.name, maxHp: hp, currentHp: hp, types: t.types, status: freshStatus(), boosts: freshBoosts() };
}

function teamState(cfg: EngineConfig, view: Side): BattleState {
  const s = new BattleState(new DamageCalcService());
  s.format.set('doubles');
  setTeamParties(
    s,
    cfg,
    view,
    (seat) => cfg.teams[seat].map((t) => mon(t)),
    (seat) => cfg.teams[seat].map(() => [moveFor('tackle')!, moveFor('quickattack')!]),
  );
  return s;
}

/** The host's own menu: first usable move, first option; records what it was asked. */
class RecordingPlayer implements SideController {
  readonly asked: Slot[] = [];
  async chooseCommands(reqs: CommandRequest[]): Promise<(Command | null)[]> {
    const cmds: (Command | null)[] = [];
    for (const r of reqs) {
      this.asked.push(r.slot);
      cmds[r.slot.pos] = { kind: 'move', move: usableMoves(r)[0].move, target: null };
    }
    return cmds;
  }
  async chooseReplacement(slot: Slot, options: number[]): Promise<number> {
    this.asked.push(slot);
    return options[0];
  }
  async chooseBatonTaker(_slot: Slot, options: number[]): Promise<number> {
    return options[0];
  }
  async choosePivotTaker(_slot: Slot, options: number[]): Promise<number> {
    return options[0];
  }
}

/** A guest device's scripted answer: first move of each asked position, first option. */
function scripted(request: WireRequest): WireAnswer {
  if (request.kind !== 'commands') return { kind: 'pick', partyIdx: request.options[0] };
  const cmds: WireAnswer & { kind: 'commands' } = { kind: 'commands', cmds: [] };
  for (const r of request.requests) {
    const pos = slotFromRef(r.slot)!.pos;
    cmds.cmds[pos] = { kind: 'move', moveId: r.moves[0].moveId, target: null };
  }
  return cmds;
}

describe('2 vs 2 seats (pvp-2v2)', () => {
  it('puts the first two seats against the next two, one position each', () => {
    const local = config([0, 1, 2, 3]);
    expect(local.seats.map((s) => [s.seat, s.side, s.pos])).toEqual([
      [0, 'player', 0],
      [1, 'player', 1],
      [2, 'opponent', 0],
      [3, 'opponent', 1],
    ]);
    // Online rooms keep seat 0 for the server: seats 1–4 split the same way.
    const online = config([4, 2, 1, 3]);
    expect(online.seats.map((s) => [s.seat, s.side, s.pos])).toEqual([
      [1, 'player', 0],
      [2, 'player', 1],
      [3, 'opponent', 0],
      [4, 'opponent', 1],
    ]);
    expect(Object.values(local.teams).every((t) => t.length === 3)).toBeTrue();
    expect(teamName(local, 'opponent')).toBe('P2 & P3');
    expect(seatsOnSide(online, 'player').map((s) => s.seat)).toEqual([1, 2]);
  });

  it('builds the same party order on every device, mirrored for the other team', () => {
    const cfg = config([0, 1, 2, 3]);
    const host = teamState(cfg, 'player');
    const foe = teamState(cfg, 'opponent');
    expect(host.owners).toEqual({ player: [0, 0, 0, 1, 1, 1], opponent: [0, 0, 0, 1, 1, 1] });
    expect(host.activePlayer()).toEqual([0, 3]);
    expect(host.activeOpponent()).toEqual([0, 3]);
    expect(foe.playerTeam().map((p) => p.dexId)).toEqual(host.opponentTeam().map((p) => p.dexId));
    expect(host.ppSides).toEqual({ player: true, opponent: true });
    expect(host.npcName()).toBe('P2 & P3');
    expect(foe.npcName()).toBe('P0 & P1');
    expect(host.bench('opponent', 1)).toEqual([4, 5]);
  });

  it('runs a whole battle, asking every player only for their own position', async () => {
    const calc = new DamageCalcService();
    const cfg = config([0, 1, 2, 3]);
    const s = teamState(cfg, 'player');
    s.reseed('team-battle');
    const hostMenu = new RecordingPlayer();
    const asked = new Map<number, Slot[]>();
    let seats!: TeamSeats;
    seats = new TeamSeats({
      config: cfg,
      state: s,
      calc,
      local: { seat: 0, controller: hostMenu },
      sendRequest: (seat, r) => {
        const slots =
          r.kind === 'commands' ? r.requests.map((q) => slotFromRef(q.slot)!) : [slotFromRef(r.slot)!];
        asked.set(seat, [...(asked.get(seat) ?? []), ...slots]);
        setTimeout(() => seats.answer(seat, r.requestId, scripted(r)));
      },
      settledSeq: () => 0,
      onForfeit: () => fail('nobody forfeits'),
    });
    const engine = new BattleEngine(s, new HeadlessPresenter(), seats.controllers, calc, new StatusService(), new StatChangeService());
    const placed: { side: Side; pos: SlotPos; idx: number }[] = [];
    const setActive = s.setActive.bind(s);
    spyOn(s, 'setActive').and.callFake((side: Side, pos: SlotPos, idx: number) => {
      placed.push({ side, pos, idx });
      setActive(side, pos, idx);
    });
    s.phase.set('fight');
    await engine.run();

    expect(s.phase()).toBe('result');
    const own = (side: Side, pos: SlotPos) => (slot: Slot) => slot.side === side && slot.pos === pos;
    expect(hostMenu.asked.length).toBeGreaterThan(0);
    expect(hostMenu.asked.every(own('player', 0))).toBeTrue();
    expect(asked.get(1)!.every(own('player', 1))).toBeTrue();
    expect(asked.get(2)!.every(own('opponent', 0))).toBeTrue();
    expect(asked.get(3)!.every(own('opponent', 1))).toBeTrue();
    // Every send-in went to its owner's position.
    for (const p of placed) expect(s.owners[p.side]![p.idx]).toBe(p.pos);
  });

  it('hands a lost player\'s position to the AI and puts a team without players out', () => {
    const cfg = config([0, 1, 2, 3]);
    const s = teamState(cfg, 'player');
    const seats = new TeamSeats({
      config: cfg,
      state: s,
      calc: new DamageCalcService(),
      local: { seat: 0, controller: new RecordingPlayer() },
      sendRequest: () => {},
      settledSeq: () => 0,
      onForfeit: () => {},
    });
    expect(seats.seatLost(2)).toBeNull();
    expect(seats.seatLost(2)).toBeNull(); // twice changes nothing
    expect(seats.seatLost(1)).toBeNull();
    expect(seats.seatLost(3)).toBe('opponent');
    expect(seats.seatLost(9)).toBeNull();
  });

  it('a forfeit answer names the seat that gave up', async () => {
    const cfg = config([0, 1, 2, 3]);
    const s = teamState(cfg, 'player');
    const forfeits: number[] = [];
    let seats!: TeamSeats;
    seats = new TeamSeats({
      config: cfg,
      state: s,
      calc: new DamageCalcService(),
      sendRequest: (seat, r) => {
        if (seat === 3) setTimeout(() => seats.answer(seat, r.requestId, { kind: 'forfeit' }));
      },
      settledSeq: () => 0,
      onForfeit: (seat) => {
        forfeits.push(seat);
        seats.abandonAll();
      },
    });
    expect(seats.waiting).toBeFalse();
    const pending = seats.controllers.opponent.chooseReplacement({ side: 'opponent', pos: 1 }, [4]);
    expect(seats.waiting).toBeTrue();
    await pending;
    expect(forfeits).toEqual([3]);
  });
});
