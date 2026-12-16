import { LIGHT_PALETTE } from '../../shared/charts/chart-theme';
import { barHeight, radarChart, rankingChart, recordChart } from './stats-charts';

type Series = { name: string; data: unknown[]; type: string };

describe('stats charts', () => {
  const labels = { won: 'Gewonnen', lost: 'Verloren' };

  it('stacks won and lost per row, first row on top', () => {
    const opt = recordChart(
      [
        { name: 'NPC', won: 5, lost: 2 },
        { name: 'PvP', won: 1, lost: 3 },
      ],
      labels,
      LIGHT_PALETTE,
    ) as { series: Series[]; yAxis: { data: string[] } };
    expect(opt.yAxis.data).toEqual(['PvP', 'NPC']);
    expect(opt.series.map((s) => s.name)).toEqual(['Gewonnen', 'Verloren']);
    expect(opt.series[0].data).toEqual([1, 5]);
    expect(opt.series[1].data).toEqual([3, 2]);
  });

  it('draws a ranking with the largest value on top', () => {
    const opt = rankingChart(
      [
        { name: 'Glurak', value: 9 },
        { name: 'Turtok', value: 4 },
      ],
      'Einsätze',
      LIGHT_PALETTE,
    ) as { series: Series[]; yAxis: { data: string[] } };
    expect(opt.yAxis.data).toEqual(['Turtok', 'Glurak']);
    expect(opt.series[0].data).toEqual([4, 9]);
  });

  it('gives every radar spoke the same scale', () => {
    const opt = radarChart(
      [
        { name: 'Feuer', value: 6 },
        { name: 'Wasser', value: 2 },
        { name: 'Pflanze', value: 0 },
      ],
      'Einsätze',
      LIGHT_PALETTE,
    ) as { radar: { indicator: { name: string; max: number }[] }; series: { data: { value: number[] }[] }[] };
    expect(opt.radar.indicator.map((i) => i.max)).toEqual([6, 6, 6]);
    expect(opt.series[0].data[0].value).toEqual([6, 2, 0]);
  });

  it('grows bar charts with their rows', () => {
    expect(barHeight(1)).toBe(120);
    expect(barHeight(10)).toBeGreaterThan(barHeight(5));
  });
});
