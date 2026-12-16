import type { EChartsCoreOption } from 'echarts/core';
import { axisStyle, chartBase, chartTooltip, type ChartPalette } from '../../shared/charts/chart-theme';

/**
 * Chart options of the statistics page, as pure functions of already
 * translated rows (tested without a browser). Look: `shared/charts/chart-theme`.
 */

/** One bar of a ranking. */
export interface RankRow {
  name: string;
  value: number;
}

/** One row with won / lost counts (record per team, runs per challenge). */
export interface RecordRow {
  name: string;
  won: number;
  lost: number;
}

/** Words the charts show, already in the viewer's language. */
export interface StatsChartLabels {
  won: string;
  lost: string;
}

/** Height in px of a horizontal bar chart with `rows` bars. */
export function barHeight(rows: number): number {
  return Math.max(120, rows * 30 + 48);
}

/** Horizontal stacked bars: won / lost per row (first row on top), totals on the right. */
export function recordChart(rows: RecordRow[], l: StatsChartLabels, p: ChartPalette): EChartsCoreOption {
  const list = [...rows].reverse();
  const bar = (name: string, color: string, data: number[], last: boolean) => ({
    name,
    type: 'bar',
    stack: 'total',
    barMaxWidth: 20,
    itemStyle: { color, borderRadius: last ? [0, 4, 4, 0] : 0 },
    label: {
      show: true,
      color: '#ffffff',
      formatter: (d: { value: number }) => (d.value > 0 ? String(d.value) : ''),
    },
    data,
  });
  return {
    ...chartBase(p),
    tooltip: chartTooltip(p, { trigger: 'axis', axisPointer: { type: 'shadow' } }),
    legend: { bottom: 0, textStyle: { color: p.text }, icon: 'circle' },
    grid: { left: 8, right: 24, top: 8, bottom: 32, containLabel: true },
    xAxis: { type: 'value', minInterval: 1, ...axisStyle(p) },
    yAxis: { type: 'category', data: list.map((r) => r.name), ...axisStyle(p), axisLabel: { color: p.text } },
    series: [
      bar(l.won, p.series[0], list.map((r) => r.won), false),
      bar(l.lost, p.series[1], list.map((r) => r.lost), true),
    ],
  };
}

/** Horizontal bars: a ranking, the largest value on top, values as direct labels. */
export function rankingChart(rows: RankRow[], seriesName: string, p: ChartPalette, color = p.series[0]): EChartsCoreOption {
  const list = [...rows].reverse();
  return {
    ...chartBase(p),
    tooltip: chartTooltip(p, { trigger: 'axis', axisPointer: { type: 'shadow' } }),
    grid: { left: 8, right: 40, top: 8, bottom: 8, containLabel: true },
    xAxis: { type: 'value', minInterval: 1, ...axisStyle(p), axisLabel: { show: false } },
    yAxis: { type: 'category', data: list.map((r) => r.name), ...axisStyle(p), axisLabel: { color: p.text } },
    series: [
      {
        name: seriesName,
        type: 'bar',
        barMaxWidth: 18,
        itemStyle: { color, borderRadius: [0, 4, 4, 0] },
        label: { show: true, position: 'right', color: p.text },
        data: list.map((r) => r.value),
      },
    ],
  };
}

/**
 * Radar: one spoke per row (a type or a type combination), one shared scale
 * so the spokes compare. Needs at least three rows to read as a shape.
 */
export function radarChart(rows: RankRow[], seriesName: string, p: ChartPalette, color = p.series[0]): EChartsCoreOption {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return {
    ...chartBase(p),
    tooltip: chartTooltip(p, { trigger: 'item' }),
    radar: {
      radius: '55%',
      center: ['50%', '52%'],
      indicator: rows.map((r) => ({ name: r.name, max })),
      axisName: { color: p.text, fontSize: 11 },
      axisLine: { lineStyle: { color: p.grid } },
      splitLine: { lineStyle: { color: p.grid } },
      splitArea: { show: false },
    },
    series: [
      {
        name: seriesName,
        type: 'radar',
        symbolSize: 4,
        lineStyle: { width: 2, color },
        itemStyle: { color },
        areaStyle: { color, opacity: 0.2 },
        data: [{ name: seriesName, value: rows.map((r) => r.value) }],
      },
    ],
  };
}
