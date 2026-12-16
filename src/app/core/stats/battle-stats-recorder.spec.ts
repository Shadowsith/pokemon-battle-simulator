import type { Slot } from '../battle/battle-format';
import { BattleEngine } from '../battle/engine/battle-engine';
import { BattleState } from '../battle/engine/battle-state';
import { NpcController } from '../battle/engine/npc-controller';
import { HeadlessPresenter } from '../battle/engine/presenter';
import { L, type LogLine } from '../battle/log-line';
import { toBattlePokemon } from '../models/battle-pokemon';
import { MOVE_LIBRARY, type Move } from '../models/move.model';
import { DamageCalcService } from '../services/damage-calc.service';
import { StatChangeService } from '../services/stat-change.service';
import { StatusService } from '../services/status.service';
import { BattleStatsRecorder, StatsRecordingPresenter, type StatsContext } from './battle-stats-recorder';

const move = (id: string): Move => MOVE_LIBRARY.find((m) => m.showdownId === id)!;
const P0: Slot = { side: 'player', pos: 0 };
const P1: Slot = { side: 'player', pos: 1 };
const O0: Slot = { side: 'opponent', pos: 0 };

const CONTEXT: StatsContext = { kind: 'npc', team: { id: 't', name: 'Team' }, challenge: null, myPos: null };

/** A fake battle: Glurak in player slot 0, Turtok in player slot 1, Bisaflor on the other side. */
function fakeView(log: LogLine | null = null) {
  const mons: Record<string, { dexId: number; types: string[] }> = {
    'player:0': { dexId: 6, types: ['fire', 'flying'] },
    'player:1': { dexId: 9, types: ['water'] },
    'opponent:0': { dexId: 3, types: ['grass', 'poison'] },
  };
  return { monAt: (s: Slot) => mons[`${s.side}:${s.pos}`] ?? null, log: () => log };
}

describe('BattleStatsRecorder', () => {
  it('counts send-outs, moves, damaging hits on foes and switches of the player side', () => {
    const r = new BattleStatsRecorder(fakeView(), CONTEXT);
    r.sendOut(P0);
    r.sendOut(O0); // the opponent's Pokémon is never counted
    r.move(move('flamethrower'), P0, O0);
    r.hit();
    r.move(move('gigadrain'), O0, P0);
    r.hit(); // the foe's hit
    r.move(move('solarbeam'), P0, O0, 'charge'); // turn 1 of a two-turn move is no use
    r.recall(P0);
    const rec = r.result(true);
    expect(rec.tally.mons['6']).toEqual({ uses: 1, hits: 1, switches: 1 });
    expect(rec.tally.mons['3']).toBeUndefined();
    expect(rec.tally.combos['Fire/Flying']).toEqual({ uses: 1, hits: 1, switches: 1 });
    expect(rec.tally.moves['flamethrower']).toEqual({ uses: 1, hits: 1 });
    expect(rec.tally.moves['solarbeam']).toBeUndefined();
    expect(rec.tally.moveTypes['Fire']).toEqual({ uses: 1, hits: 1 });
    expect(rec).toEqual(jasmine.objectContaining({ kind: 'npc', won: true, team: { id: 't', name: 'Team' } }));
  });

  it('only counts its own position in a multi battle', () => {
    const r = new BattleStatsRecorder(fakeView(), { ...CONTEXT, myPos: 1 });
    r.sendOut(P0);
    r.sendOut(P1);
    r.move(move('surf'), P1, O0);
    r.hit();
    r.move(move('flamethrower'), P0, O0);
    r.hit();
    const rec = r.result(false);
    expect(Object.keys(rec.tally.mons)).toEqual(['9']);
    expect(rec.tally.mons['9'].hits).toBe(1);
  });

  it('does not count a hit on an ally', () => {
    const r = new BattleStatsRecorder(fakeView(), CONTEXT);
    r.move(move('earthquake'), P0, O0);
    r.flash(P1);
    r.hit();
    expect(r.result(true).tally.mons['6']).toBeUndefined();
  });

  it("counts the player's own bag items only", () => {
    const own = new BattleStatsRecorder(fakeView(L('battle.log.bag.useSelf')), CONTEXT);
    own.item('potion', P0);
    own.item('potion', O0);
    own.item('revive', null); // bench target: the log line says whose bag it was
    expect(own.result(true).tally.items).toEqual({ potion: 1, revive: 1 });

    const npc = new BattleStatsRecorder(fakeView(L('battle.log.bag.useNpc')), CONTEXT);
    npc.item('revive', null);
    expect(npc.result(true).tally.items).toEqual({});
  });
});

describe('StatsRecordingPresenter', () => {
  it('counts a whole headless battle and hands its record over once', async () => {
    const calc = new DamageCalcService();
    const state = new BattleState(calc);
    state.reseed('stats-recorder');
    state.format.set('singles');
    const hp = (d: number) => calc.hpStat(d);
    const glurak = { speciesNum: 6, name: 'Glurak', types: ['Fire', 'Flying'], moves: ['flamethrower', 'airslash'] };
    const turtok = { speciesNum: 9, name: 'Turtok', types: ['Water'], moves: ['surf'] };
    const bisaflor = { speciesNum: 3, name: 'Bisaflor', types: ['Grass', 'Poison'], moves: ['gigadrain'] };
    state.playerTeam.set([glurak, turtok].map((m) => toBattlePokemon(m, hp)));
    state.playerMovesets.set([glurak, turtok].map((m) => m.moves.map(move)));
    state.opponentTeam.set([bisaflor].map((m) => toBattlePokemon(m, hp)));
    state.opponentMovesets.set([bisaflor.moves.map(move)]);
    state.activePlayer.set([0]);
    state.activeOpponent.set([0]);

    const presenter = new StatsRecordingPresenter(new HeadlessPresenter(), state);
    presenter.begin({ ...CONTEXT, challenge: 'gyms' });
    const npc = (side: 'player' | 'opponent') => new NpcController(state, calc, side, async () => {});
    const engine = new BattleEngine(
      state,
      presenter,
      { player: npc('player'), opponent: npc('opponent') },
      calc,
      new StatusService(),
      new StatChangeService(),
    );
    state.phase.set('fight');
    await engine.run();

    const rec = presenter.end(state.outcome() === 'win');
    expect(rec).not.toBeNull();
    expect(rec!.challenge).toBe('gyms');
    expect(rec!.tally.mons['6'].uses).toBeGreaterThanOrEqual(1); // the lead
    expect(rec!.tally.mons['3']).toBeUndefined();
    const used = Object.values(rec!.tally.moves).reduce((n, m) => n + m.uses, 0);
    const hits = Object.values(rec!.tally.mons).reduce((n, m) => n + m.hits, 0);
    expect(used).toBeGreaterThan(0);
    expect(hits).toBeGreaterThan(0);
    expect(presenter.end(true)).toBeNull();
  });

  it('records nothing when the battle is not counted', () => {
    const presenter = new StatsRecordingPresenter(new HeadlessPresenter(), fakeView());
    presenter.begin(null);
    void presenter.sendOut(P0);
    expect(presenter.end(true)).toBeNull();
  });
});
