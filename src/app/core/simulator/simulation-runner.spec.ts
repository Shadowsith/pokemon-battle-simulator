import { GYM_REGIONS } from '../models/gym-leader.model';
import { CHALLENGE_RUN_RULES, CLASSIC_RUN_RULES } from '../models/run-recovery-rules.model';
import { freshBoosts, freshStatus, type BattlePokemon } from '../models/pokemon.model';
import type { RunMon } from '../models/trainer-run.model';
import { playChunk } from './simulation-chunk';
import { SimulationRunner, applyCarry, leads, nextCarry } from './simulation-runner';
import { SimulationStatsCollector } from './simulation-stats';
import type { SimPlan } from './simulation.model';

const KANTO = GYM_REGIONS.find((r) => r.id === 'kanto')!;
/** The last Kanto leader's team plays the player: strong enough to get somewhere. */
const PLAYER: RunMon[] = KANTO.members[KANTO.members.length - 1].team;

function plan(fights = 3, rules = CHALLENGE_RUN_RULES): SimPlan {
  return {
    format: 'singles',
    variants: [{ player: PLAYER, fights: KANTO.members.slice(0, fights).map((m) => ({ name: m.name, team: m.team })) }],
    rules: { recovery: rules, playerBag: null, maxItemUses: 0 },
    seed: 'spec',
    turnLimit: 300,
  };
}

function mon(hp: number, max = 100): BattlePokemon {
  return {
    dexId: 25,
    name: 'Pikachu',
    maxHp: max,
    currentHp: hp,
    types: ['electric'],
    status: { ...freshStatus(), major: 'par' },
    boosts: freshBoosts(),
  };
}

describe('SimulationRunner', () => {
  it('plays a run fight by fight and stops at the first loss', async () => {
    const stats = new SimulationStatsCollector(3);
    const runner = new SimulationRunner(plan());
    for (let i = 0; i < 4; i++) await runner.playRun(i, stats);
    const s = stats.snapshot();
    expect(s.runs).toBe(4);
    expect(s.outcomes.length).toBe(4);
    expect(s.stages[0].reached).toBe(4);
    // Every later stage is reached only by runs that won the one before.
    expect(s.stages[1].reached).toBe(s.stages[0].won);
    expect(s.stages[2].reached).toBe(s.stages[1].won);
    expect(s.wins).toBe(s.stages[2].won);
    expect(s.battles).toBe(s.stages.reduce((n, st) => n + st.reached, 0));
    expect(Object.keys(s.mons).length).toBe(PLAYER.length);
    expect(s.turns).toBeGreaterThan(0);
  });

  it('is deterministic for a seed', async () => {
    const a = await playChunk(plan(2), 0, 3, () => {});
    const b = await playChunk(plan(2), 0, 3, () => {});
    expect(a).toEqual(b);
  });

  it('reports time-limit draws', async () => {
    const p = { ...plan(1), turnLimit: 1 };
    const s = await playChunk(p, 0, 2, () => {});
    expect(s.timeouts).toBe(2);
    expect(s.outcomes).toBe('tt');
  });

  it('stops a chunk when cancelled', async () => {
    let calls = 0;
    const s = await playChunk(plan(1), 0, 50, () => {}, () => calls++ >= 2);
    expect(s.runs).toBe(2);
  });
});

describe('run carry', () => {
  it('carries HP, status and PP under the challenge rules', () => {
    const carry = nextCarry([mon(40), mon(0)], { '0:tackle': 3 }, CHALLENGE_RUN_RULES);
    expect(carry.hp).toEqual([40, 0]);
    expect(carry.status[0].major).toBe('par');
    expect(carry.status[1].major).toBeNull(); // fainted: status cleared
    expect(carry.pp).toEqual({ '0:tackle': 3 });
  });

  it('restores everything under the classic rules', () => {
    const carry = nextCarry([mon(40)], { '0:tackle': 3 }, CLASSIC_RUN_RULES);
    expect(carry.hp).toBeUndefined();
    expect(carry.status[0].major).toBeNull();
    expect(carry.pp).toEqual({});
  });

  it('revives fainted Pokémon when the rules say so', () => {
    const carry = nextCarry([mon(0)], {}, { ...CHALLENGE_RUN_RULES, fainted: 'revive' });
    expect(carry.hp).toEqual([null]);
    expect(applyCarry([mon(100)], carry)[0].currentHp).toBe(100);
  });

  it('applyCarry clamps HP and leads skip fainted Pokémon', () => {
    const team = applyCarry([mon(100), mon(100), mon(100)], { status: [], pp: {}, hp: [0, 250, 30] });
    expect(team.map((p) => p.currentHp)).toEqual([0, 100, 30]);
    expect(leads(team, 'singles')).toEqual([1]);
    expect(leads(team, 'doubles')).toEqual([1, 2]);
    expect(leads([mon(0), mon(10)], 'doubles')).toEqual([1, -1]);
  });
});
