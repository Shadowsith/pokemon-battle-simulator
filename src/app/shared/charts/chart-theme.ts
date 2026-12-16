import type { EChartsCoreOption } from 'echarts/core';

/**
 * Shared look of the app's ECharts charts (simulator report, statistics).
 * Colours follow the validated reference palette of the dataviz guide:
 * categorical slots in fixed order, a light and a dark step each; text uses
 * the text inks, never series colours.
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

/** Common options: transparent background, theme text, a tooltip on the surface colour. */
export function chartBase(p: ChartPalette): EChartsCoreOption {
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

/** The tooltip of {@link chartBase} with extra settings. */
export function chartTooltip(p: ChartPalette, extra: Record<string, unknown>): Record<string, unknown> {
  return { ...(chartBase(p)['tooltip'] as object), ...extra };
}

/** Axis lines, labels and split lines in the palette's quiet inks. */
export function axisStyle(p: ChartPalette) {
  return {
    axisLine: { lineStyle: { color: p.grid } },
    axisTick: { show: false },
    axisLabel: { color: p.muted },
    splitLine: { lineStyle: { color: p.grid, type: 'dashed' as const } },
    nameTextStyle: { color: p.muted },
  };
}
