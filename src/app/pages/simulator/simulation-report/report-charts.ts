import type { EChartsCoreOption } from 'echarts/core';
import { convergence, rate, runEnds, turnBuckets } from '../../../core/simulator/simulation-stats';
import type { SimulationStats } from '../../../core/simulator/simulation.model';

/**
 * Chart options of the simulator report, as pure functions of the
 * statistics (tested without a browser). Colours follow the validated
 * reference palette of the dataviz guide: categorical slots in fixed order,
 * a light and a dark step each; text uses the text inks, never series colours.
 */
export interface ChartPalette {
  text: string;
  muted: string;
  grid: string;
  surface: string;
  series: [string, string, string];
}

export const LIGHT_PALETTE: ChartPalette = {
  text: '#191919',
  muted: '#666666',
  grid: '#e4e4e4',
  surface: '#ffffff',
  series: ['#257de0', '#f47230', '#00b894'],
};

export const DARK_PALETTE: ChartPalette = {
  text: '#efefef',
  muted: '#9c9c9c',
  grid: '#333333',
  surface: '#1e1e1e',
  series: ['#338ced', '#e76624', '#00a888'],
};

/** Words the charts show, already in the viewer's language. */
export interface ChartLabels {
  win: string;
  loss: string;
  timeout: string;
  winRate: string;
  runs: string;
  rounds: string;
  fights: string;
  reachedWon: string;
  endedHere: string;
  kosPerFight: string;
}

const pct = (v: number) => `${(v * 100).toFixed(1)} %`;

function base(p: ChartPalette): EChartsCoreOption {
  return {
    backgroundColor: 'transparent',
    textStyle: { color: p.text, fontFamily: 'inherit' },
    animationDuration: 400,
    tooltip: {
      backgroundColor: p.surface,
      borderColor: p.grid,
      textStyle: { color: p.text },
    },
  };
}

function axisStyle(p: ChartPalette) {
  return {
    axisLine: { lineStyle: { color: p.grid } },
    axisTick: { show: false },
    axisLabel: { color: p.muted },
    splitLine: { lineStyle: { color: p.grid, type: 'dashed' as const } },
    nameTextStyle: { color: p.muted },
  };
}

/** Category labels turn when they would collide (many fights or long names). */
function rotateFor(names: readonly string[]): number {
  const longest = Math.max(0, ...names.map((n) => n.length));
  return names.length > 5 || names.length * longest > 40 ? 30 : 0;
}

/** Donut: runs won / lost / time limit, with the shares as direct labels. */
export function outcomeChart(stats: SimulationStats, l: ChartLabels, p: ChartPalette): EChartsCoreOption {
  const lost = stats.runs - stats.wins - stats.timeouts;
  const data = [
    { name: l.win, value: stats.wins, itemStyle: { color: p.series[0] } },
    { name: l.loss, value: lost, itemStyle: { color: p.series[1] } },
    { name: l.timeout, value: stats.timeouts, itemStyle: { color: p.series[2] } },
  ].filter((d) => d.value > 0);
  return {
    ...base(p),
    tooltip: { ...(base(p)['tooltip'] as object), trigger: 'item', formatter: '{b}: {c} ({d} %)' },
    legend: { bottom: 0, textStyle: { color: p.text }, icon: 'circle' },
    series: [
      {
        type: 'pie',
        radius: ['40%', '62%'],
        center: ['50%', '45%'],
        itemStyle: { borderColor: p.surface, borderWidth: 2, borderRadius: 4 },
        label: { color: p.text, formatter: '{d} %', overflow: 'none' },
        data,
      },
    ],
  };
}

/** Line: running win rate over the runs (does the estimate settle?). */
export function convergenceChart(stats: SimulationStats, l: ChartLabels, p: ChartPalette): EChartsCoreOption {
  const points = convergence(stats.outcomes);
  const final = rate(stats.wins, stats.runs);
  return {
    ...base(p),
    tooltip: {
      ...(base(p)['tooltip'] as object),
      trigger: 'axis',
      axisPointer: { type: 'line', lineStyle: { color: p.muted } },
      valueFormatter: (v: unknown) => pct(Number(v)),
    },
    grid: { left: 52, right: 56, top: 16, bottom: 40 },
    xAxis: { type: 'value', name: l.runs, nameLocation: 'middle', nameGap: 26, min: 1, max: 'dataMax', ...axisStyle(p) },
    yAxis: {
      type: 'value',
      min: 0,
      max: 1,
      ...axisStyle(p),
      axisLabel: { color: p.muted, formatter: (v: number) => `${Math.round(v * 100)} %` },
    },
    series: [
      {
        name: l.winRate,
        type: 'line',
        showSymbol: false,
        lineStyle: { width: 2, color: p.series[0] },
        itemStyle: { color: p.series[0] },
        data: points,
        markLine: {
          silent: true,
          symbol: 'none',
          lineStyle: { color: p.muted, type: 'dashed' },
          label: { color: p.text, formatter: pct(final) },
          data: [{ yAxis: final }],
        },
      },
    ],
  };
}

/** Bars: how many fights lasted how many rounds (bucketed for long fights). */
export function turnsChart(stats: SimulationStats, l: ChartLabels, p: ChartPalette): EChartsCoreOption {
  const max = Math.max(0, ...Object.keys(stats.turnHistogram).map(Number));
  const width = max > 120 ? 10 : max > 50 ? 5 : 1;
  const buckets = turnBuckets(stats, width);
  const label = (b: number) => (width === 1 ? String(b) : `${b}–${b + width - 1}`);
  return {
    ...base(p),
    tooltip: { ...(base(p)['tooltip'] as object), trigger: 'axis', axisPointer: { type: 'shadow' } },
    grid: { left: 48, right: 16, top: 16, bottom: 40 },
    xAxis: {
      type: 'category',
      name: l.rounds,
      nameLocation: 'middle',
      nameGap: 26,
      data: buckets.map(([b]) => label(b)),
      ...axisStyle(p),
    },
    yAxis: { type: 'value', minInterval: 1, ...axisStyle(p) },
    series: [
      {
        name: l.fights,
        type: 'bar',
        barMaxWidth: 24,
        itemStyle: { color: p.series[0], borderRadius: [4, 4, 0, 0] },
        data: buckets.map(([, n]) => n),
      },
    ],
  };
}

/** Bars: the win rate of each fight among the runs that reached it. */
export function stageRateChart(stats: SimulationStats, stageLabels: string[], l: ChartLabels, p: ChartPalette): EChartsCoreOption {
  const names = stats.stages.map((_, i) => stageLabels[i] ?? String(i + 1));
  return {
    ...base(p),
    tooltip: {
      ...(base(p)['tooltip'] as object),
      trigger: 'axis',
      axisPointer: { type: 'shadow' },
      formatter: (params: { dataIndex: number }[]) => {
        const i = params[0]?.dataIndex ?? 0;
        const st = stats.stages[i];
        return `${names[i]}<br/>${l.reachedWon}: ${st.won} / ${st.reached} (${pct(rate(st.won, st.reached))})`;
      },
    },
    grid: { left: 48, right: 16, top: 24, bottom: 64 },
    xAxis: { type: 'category', data: names, ...axisStyle(p), axisLabel: { color: p.muted, interval: 0, rotate: rotateFor(names) } },
    yAxis: {
      type: 'value',
      min: 0,
      max: 1,
      ...axisStyle(p),
      axisLabel: { color: p.muted, formatter: (v: number) => `${Math.round(v * 100)} %` },
    },
    series: [
      {
        name: l.winRate,
        type: 'bar',
        barMaxWidth: 32,
        itemStyle: { color: p.series[0], borderRadius: [4, 4, 0, 0] },
        label: { show: true, position: 'top', color: p.text, formatter: (d: { value: number }) => `${Math.round(d.value * 100)} %` },
        data: stats.stages.map((st) => rate(st.won, st.reached)),
      },
    ],
  };
}

/** Bars: at which fight the runs ended (lost or time limit). */
export function runEndChart(stats: SimulationStats, stageLabels: string[], l: ChartLabels, p: ChartPalette): EChartsCoreOption {
  const names = stats.stages.map((_, i) => stageLabels[i] ?? String(i + 1));
  return {
    ...base(p),
    tooltip: { ...(base(p)['tooltip'] as object), trigger: 'axis', axisPointer: { type: 'shadow' } },
    grid: { left: 48, right: 16, top: 24, bottom: 64 },
    xAxis: { type: 'category', data: names, ...axisStyle(p), axisLabel: { color: p.muted, interval: 0, rotate: rotateFor(names) } },
    yAxis: { type: 'value', minInterval: 1, ...axisStyle(p) },
    series: [
      {
        name: l.endedHere,
        type: 'bar',
        barMaxWidth: 32,
        itemStyle: { color: p.series[1], borderRadius: [4, 4, 0, 0] },
        label: { show: true, position: 'top', color: p.text },
        data: runEnds(stats),
      },
    ],
  };
}

/** Horizontal bars: K.O.s per fight of each of the player's Pokémon. */
export function kosChart(rows: { name: string; kosPerFight: number }[], l: ChartLabels, p: ChartPalette): EChartsCoreOption {
  const list = [...rows].reverse(); // first party slot on top
  return {
    ...base(p),
    tooltip: {
      ...(base(p)['tooltip'] as object),
      trigger: 'axis',
      axisPointer: { type: 'shadow' },
      valueFormatter: (v: unknown) => Number(v).toFixed(2),
    },
    grid: { left: 96, right: 40, top: 8, bottom: 24 },
    xAxis: { type: 'value', ...axisStyle(p) },
    yAxis: { type: 'category', data: list.map((r) => r.name), ...axisStyle(p), axisLabel: { color: p.text } },
    series: [
      {
        name: l.kosPerFight,
        type: 'bar',
        barMaxWidth: 18,
        itemStyle: { color: p.series[0], borderRadius: [0, 4, 4, 0] },
        label: { show: true, position: 'right', color: p.text, formatter: (d: { value: number }) => d.value.toFixed(2) },
        data: list.map((r) => Number(r.kosPerFight.toFixed(3))),
      },
    ],
  };
}
