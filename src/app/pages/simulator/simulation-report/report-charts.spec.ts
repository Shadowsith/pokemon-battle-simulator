import { SimulationStatsCollector } from '../../../core/simulator/simulation-stats';
import {
  DARK_PALETTE,
  LIGHT_PALETTE,
  convergenceChart,
  kosChart,
  outcomeChart,
  runEndChart,
  stageRateChart,
  turnsChart,
  type ChartLabels,
} from './report-charts';

const LABELS: ChartLabels = {
  win: 'Sieg',
  loss: 'Niederlage',
  timeout: 'Zeitlimit',
  winRate: 'Siegquote',
  runs: 'Durchläufe',
  rounds: 'Runden',
  fights: 'Kämpfe',
  reachedWon: 'Gewonnen / erreicht',
  endedHere: 'Ausgeschieden',
  kosPerFight: 'K.O.s pro Kampf',
};

function stats() {
  const c = new SimulationStatsCollector(2);
  const rec = (stage: number, outcome: 'win' | 'loss', turns: number) =>
    c.recordFight({ stage, outcome, turns, player: [], opponents: [] });
  rec(0, 'win', 10);
  rec(1, 'loss', 12);
  c.recordRun('l');
  rec(0, 'win', 8);
  rec(1, 'win', 9);
  c.recordRun('w');
  return c.snapshot();
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const series = (o: any) => o.series[0];

describe('report charts', () => {
  it('outcome donut drops empty slices and uses palette slots in order', () => {
    const o = outcomeChart(stats(), LABELS, LIGHT_PALETTE);
    const data = series(o).data;
    expect(data.map((d: { name: string }) => d.name)).toEqual(['Sieg', 'Niederlage']);
    expect(data[0].itemStyle.color).toBe(LIGHT_PALETTE.series[0]);
    expect(data[1].itemStyle.color).toBe(LIGHT_PALETTE.series[1]);
  });

  it('convergence ends on the final win rate', () => {
    const o = convergenceChart(stats(), LABELS, DARK_PALETTE);
    const data = series(o).data;
    expect(data[data.length - 1]).toEqual([2, 0.5]);
    expect(series(o).lineStyle.color).toBe(DARK_PALETTE.series[0]);
  });

  it('stage charts show one bar per fight', () => {
    const s = stats();
    expect(series(stageRateChart(s, ['A', 'B'], LABELS, LIGHT_PALETTE)).data).toEqual([1, 0.5]);
    expect(series(runEndChart(s, ['A', 'B'], LABELS, LIGHT_PALETTE)).data).toEqual([0, 1]);
  });

  it('turns chart lists the round counts', () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const o: any = turnsChart(stats(), LABELS, LIGHT_PALETTE);
    expect(o.xAxis.data).toEqual(['8', '9', '10', '12']);
    expect(series(o).data).toEqual([1, 1, 1, 1]);
  });

  it('K.O. chart puts the first party slot on top', () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const o: any = kosChart([{ name: 'A', kosPerFight: 1 }, { name: 'B', kosPerFight: 0.5 }], LABELS, LIGHT_PALETTE);
    expect(o.yAxis.data).toEqual(['B', 'A']);
  });
});
