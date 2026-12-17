import { TestBed } from '@angular/core/testing';
import { DamageCalcService } from '../services/damage-calc.service';
import { MOVE_LIBRARY, Move } from '../models/move.model';
import { BattlePokemon, Boosts, freshBoosts, freshStatus } from '../models/pokemon.model';
import { Side } from './battle-format';
import { MatchupEstimator, MatchupMon, koOdds } from './npc-matchup';
import { NpcSwitchAdvisor, SwitchCandidate, SwitchContext } from './npc-switch';
import { NpcController } from './engine/npc-controller';
import { CommandRequest } from './engine/controller';
import { ScenarioBuilder } from './engine/testing';
import { BattleState } from './engine/battle-state';

const move = (id: string): Move => MOVE_LIBRARY.find((m) => m.showdownId === id)!;

describe('NPC switching', () => {
  let calc: DamageCalcService;
  let est: MatchupEstimator;
  const advisor = new NpcSwitchAdvisor();

  beforeEach(() => {
    TestBed.configureTestingModule({});
    calc = TestBed.inject(DamageCalcService);
    est = new MatchupEstimator(calc, { field: { format: 'singles', alive: () => true }, weather: null });
  });

  function mon(dexId: number, types: string[], hpFrac = 1, boosts: Partial<Boosts> = {}): BattlePokemon {
    const max = calc.hpStat(dexId);
    return {
      dexId,
      name: `#${dexId}`,
      maxHp: max,
      currentHp: Math.round(max * hpFrac),
      types,
      status: freshStatus(),
      boosts: { ...freshBoosts(), ...boosts },
    };
  }
  const side = (s: Side, m: BattlePokemon, moves: string[]): MatchupMon => ({ mon: m, side: s, moves: moves.map(move) });
  const cand = (idx: number, m: BattlePokemon, moves: string[]): SwitchCandidate => ({ idx, ...side('opponent', m, moves) });

  const raichu = (hp = 1) => side('player', mon(26, ['electric'], hp), ['thunderbolt', 'quickattack']);
  const blastoise = (hp = 1) => side('opponent', mon(9, ['water'], hp), ['surf', 'icebeam']);
  const golem = () => cand(1, mon(76, ['rock', 'ground']), ['earthquake', 'stoneedge']);
  const pidgeot = () => cand(2, mon(18, ['normal', 'flying']), ['bravebird']);

  function decide(user: MatchupMon, foes: MatchupMon[], candidates: SwitchCandidate[], extra: Partial<SwitchContext> = {}) {
    return advisor.decide({
      estimator: est,
      user,
      foes,
      candidates,
      turnsSinceSwitch: Infinity,
      hasSubstitute: false,
      rng: () => 0,
      ...extra,
    });
  }

  it('switches a Water-type facing an Electric-type out for a Ground-type', () => {
    const v = decide(blastoise(), [raichu()], [golem(), pidgeot()]);
    expect(v.reason).toBe('switch');
    expect(v.to).toBe(1);
    expect(v.stay!.advantage).toBeLessThan(0);
  });

  it('stays when the foe is low enough to KO this turn', () => {
    const v = decide(blastoise(), [raichu(0.15)], [golem()]);
    expect(v.to).toBeNull();
    expect(v.reason).toBe('can-ko');
  });

  it('stays when its super-effective move lands first', () => {
    // Gyarados after a Dragon Dance outspeeds Raichu and KOs it with Earthquake.
    const gyarados = side('opponent', mon(130, ['water', 'flying'], 1, { atk: 1, spe: 1 }), ['waterfall', 'earthquake']);
    const v = decide(gyarados, [raichu()], [golem()]);
    expect(v.to).toBeNull();
    expect(v.reason).toBe('can-ko');
  });

  it('still leaves when the super-effective move comes too late (slower and KO\'d first)', () => {
    const gyarados = side('opponent', mon(130, ['water', 'flying']), ['waterfall', 'earthquake']);
    expect(decide(gyarados, [raichu()], [golem()]).to).toBe(1);
  });

  it('stays when no reserve does better', () => {
    const v = decide(blastoise(), [raichu()], [pidgeot()]);
    expect(v.to).toBeNull();
    expect(v.reason).toBe('no-better-option');
  });

  it('stays at low HP instead of costing a reserve a free hit', () => {
    expect(decide(blastoise(0.2), [raichu()], [golem()]).reason).toBe('sacrifice');
  });

  it('does not switch again right after a switch', () => {
    expect(decide(blastoise(), [raichu()], [golem()], { turnsSinceSwitch: 1 }).reason).toBe('cooldown');
    expect(decide(blastoise(), [raichu()], [golem()], { turnsSinceSwitch: 2 }).to).toBe(1);
  });

  it('stays behind a Substitute, when trapped (no reserves) and when the duel is won anyway', () => {
    expect(decide(blastoise(), [raichu()], [golem()], { hasSubstitute: true }).reason).toBe('substitute');
    expect(decide(blastoise(), [raichu()], []).reason).toBe('no-reserves');
    const charizard = side('player', mon(6, ['fire', 'flying']), ['flamethrower']);
    expect(decide(blastoise(), [charizard], [golem()]).reason).toBe('winning');
  });

  it('skips a reserve that would be KO\'d on the way in', () => {
    // Raichu's Thunderbolt (aimed at Blastoise) would hit a weakened Gyarados on entry.
    const weak = cand(3, mon(130, ['water', 'flying'], 0.3), ['earthquake']);
    expect(decide(blastoise(), [raichu()], [weak]).to).toBeNull();
  });

  it('only sometimes switches on a narrow gain (rng)', () => {
    const v = decide(blastoise(), [raichu()], [golem()], { rng: () => 0.95 });
    expect(v.reason).toBe('held-on');
  });

  it('loses boosts in the comparison', () => {
    const boosted = side('opponent', mon(9, ['water'], 1, { spa: 6 }), ['surf', 'icebeam']);
    expect(decide(boosted, [raichu()], [golem()]).to).not.toBe(1);
  });

  it('knows immunities from abilities and items', () => {
    const levitating = { ...mon(94, ['ghost', 'poison']), ability: 'levitate' as const };
    expect(est.hit(mon(76, ['rock', 'ground']), levitating, move('earthquake')).expected).toBe(0);
    const balloon = { ...mon(9, ['water']), item: 'airballoon' };
    expect(est.hit(mon(76, ['rock', 'ground']), balloon, move('earthquake')).expected).toBe(0);
  });

  it('estimates KO odds from the roll range and hit chance', () => {
    const h = est.hit(mon(76, ['rock', 'ground']), mon(26, ['electric']), move('earthquake'));
    expect(h.min).toBeLessThanOrEqual(h.max);
    expect(koOdds(h, 1)).toBe(1);
    expect(koOdds(h, h.max + 1)).toBe(0);
    const solar = est.hit(mon(3, ['grass', 'poison']), mon(9, ['water']), move('solarbeam'));
    expect(solar.charges).toBeTrue();
    expect(koOdds(solar, 1)).toBe(0); // it cannot land this turn
  });

  it('sends in the reserve that wins the duel after a faint', () => {
    const options = [cand(1, mon(9, ['water']), ['surf']), golem()];
    expect(advisor.bestReplacement(est, options, [raichu()])).toBe(1);
    expect(advisor.bestReplacement(est, [], [raichu()])).toBe(-1);
  });

  describe('in the NpcController', () => {
    function request(state: BattleState): CommandRequest {
      const slot = { side: 'opponent' as const, pos: 0 as const };
      return {
        slot,
        moves: state.movesFor('opponent', state.partyIdxAt(slot)).map((m) => ({ move: m, pp: null, locked: null })),
        switches: state.bench('opponent', 0),
        items: [],
      };
    }

    function scenario(opponent: { dexId: number; moves: string[] }[]) {
      return new ScenarioBuilder()
        .singles()
        .seed('switch-spec')
        .player({ mons: [{ dexId: 26, moves: ['thunderbolt', 'quickattack'], ability: 'static' }] })
        .opponent({ mons: opponent })
        .build();
    }

    it('answers with a switch command and then holds still for the cooldown', async () => {
      const sc = scenario([
        { dexId: 9, moves: ['surf', 'icebeam'] },
        { dexId: 76, moves: ['earthquake', 'stoneedge'] },
      ]);
      const npc = new NpcController(sc.state, calc, 'opponent', async () => {});
      sc.state.rng = () => 0;
      const [cmd] = await npc.chooseCommands([request(sc.state)]);
      expect(cmd).toEqual({ kind: 'switch', to: 1 });
      // The same position next turn: no switch back and forth.
      sc.state.turnCount++;
      const [next] = await npc.chooseCommands([request(sc.state)]);
      expect(next?.kind).toBe('move');
    });

    it('keeps attacking without a better reserve', async () => {
      const sc = scenario([
        { dexId: 9, moves: ['surf', 'icebeam'] },
        { dexId: 18, moves: ['bravebird'] },
      ]);
      const npc = new NpcController(sc.state, calc, 'opponent', async () => {});
      sc.state.rng = () => 0;
      const [cmd] = await npc.chooseCommands([request(sc.state)]);
      expect(cmd?.kind).toBe('move');
    });
  });
});
