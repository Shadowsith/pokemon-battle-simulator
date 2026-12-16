import { SimulationStatsCollector } from './simulation-stats';
import {
  SIMULATION_FILE_KIND,
  parseSimulationFile,
  sanitizeSavedSimulation,
  simulationFileName,
  toSimulationFile,
  type SavedSimulation,
} from './simulation-file';

function sample(): SavedSimulation {
  const c = new SimulationStatsCollector(1);
  c.recordFight({
    stage: 0,
    outcome: 'win',
    turns: 9,
    player: [{ dexId: 25, hpFraction: 0.4, fainted: false, kos: 3, moves: { thunderbolt: 4 } }],
    opponents: [{ dexId: 74, fainted: true }],
  });
  c.recordRun('w');
  return {
    id: 'abc',
    name: 'Kanto Läufe',
    createdAt: '2026-12-16T10:00:00.000Z',
    durationMs: 1234,
    cancelled: false,
    summary: {
      modeKey: 'simulator.mode.gyms',
      title: 'Kanto',
      playerTeamName: 'Team A',
      playerTeam: [25],
      stageLabels: ['Rocko'],
      format: 'singles',
      runs: 1,
      variants: 1,
      seed: 'sim-x',
    },
    stats: c.snapshot(),
  };
}

describe('simulation file', () => {
  it('round-trips through the export envelope', () => {
    const sim = sample();
    const text = JSON.stringify(toSimulationFile(sim));
    expect(JSON.parse(text).kind).toBe(SIMULATION_FILE_KIND);
    expect(parseSimulationFile(text)).toEqual(sim);
  });

  it('accepts a bare saved simulation', () => {
    const sim = sample();
    expect(parseSimulationFile(JSON.stringify(sim))).toEqual(sim);
  });

  it('rejects anything that is not a simulation', () => {
    expect(parseSimulationFile('not json')).toBeNull();
    expect(parseSimulationFile('[]')).toBeNull();
    expect(parseSimulationFile(JSON.stringify({ kind: SIMULATION_FILE_KIND }))).toBeNull();
    expect(parseSimulationFile(JSON.stringify({ name: 'x', stats: {} }))).toBeNull();
  });

  it('cleans hostile values', () => {
    const raw = JSON.parse(JSON.stringify(sample()));
    raw.stats.runs = -5;
    raw.stats.outcomes = 'wx?!l';
    raw.stats.mons['0-25'].moves['bad id!'] = 3;
    raw.stats.mons['bogus'] = { dexId: 'nope' };
    raw.summary.format = 'triples';
    raw.createdAt = 'yesterday';
    const sim = sanitizeSavedSimulation(raw)!;
    expect(sim.stats.runs).toBe(0);
    expect(sim.stats.outcomes).toBe('wl');
    expect(Object.keys(sim.stats.mons['0-25'].moves)).toEqual(['thunderbolt']);
    expect(sim.stats.mons['bogus']).toBeUndefined();
    expect(sim.summary.format).toBe('singles');
    expect(sim.createdAt).toBe(new Date(0).toISOString());
  });

  it('builds a safe file name', () => {
    expect(simulationFileName(sample())).toBe('simulation-kanto-laufe-2026-12-16.json');
  });
});
