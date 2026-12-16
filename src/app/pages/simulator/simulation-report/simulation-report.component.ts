import { Component, computed, inject, input } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { NgxEchartsDirective, provideEchartsCore } from 'ngx-echarts';
import { frontSpritePath } from '../../../core/models/pokemon.model';
import type { SavedSimulation } from '../../../core/simulator/simulation-file';
import { rate, wilsonInterval } from '../../../core/simulator/simulation-stats';
import { GameNameService } from '../../../core/services/game-name.service';
import { LanguageService } from '../../../core/services/language.service';
import { ThemeService } from '../../../core/services/theme.service';
import {
  DARK_PALETTE,
  LIGHT_PALETTE,
  type ChartLabels,
  convergenceChart,
  kosChart,
  outcomeChart,
  runEndChart,
  stageRateChart,
  turnsChart,
} from './report-charts';

/** One of the player's Pokémon in the report table. */
export interface MonRow {
  key: string;
  dexId: number;
  name: string;
  fights: number;
  kosPerFight: number;
  faintRate: number;
  hpLeft: number;
  topMoves: { name: string; share: number }[];
}

/** One opposing species in the report table. */
export interface OpponentRow {
  dexId: number;
  name: string;
  fights: number;
  faintRate: number;
}

/** Opposing species listed at most (the toughest ones: least often defeated). */
const OPPONENT_ROWS = 12;

/**
 * The statistics of one simulation: headline numbers, ECharts charts and
 * tables (the table view of the charts). Shared by fresh, stored and
 * imported results.
 */
@Component({
  selector: 'app-simulation-report',
  standalone: true,
  imports: [NgxEchartsDirective, TranslatePipe],
  providers: [provideEchartsCore({ echarts: () => import('../../../shared/charts/echarts-setup').then((m) => m.echarts) })],
  templateUrl: './simulation-report.component.html',
  styleUrl: './simulation-report.component.scss',
})
export class SimulationReportComponent {
  private readonly gn = inject(GameNameService);
  private readonly lang = inject(LanguageService);
  private readonly theme = inject(ThemeService);

  readonly sim = input.required<SavedSimulation>();

  readonly spritePath = frontSpritePath;
  readonly stats = computed(() => this.sim().stats);
  /** More than one fight per run: show the per-fight charts. */
  readonly isRun = computed(() => this.stats().stages.length > 1);

  private readonly palette = computed(() => (this.theme.dark() ? DARK_PALETTE : LIGHT_PALETTE));

  private readonly labels = computed<ChartLabels>(() => {
    this.lang.current();
    const t = (k: string) => this.lang.t(`simulator.chart.${k}`);
    return {
      win: t('win'),
      loss: t('loss'),
      timeout: t('timeout'),
      winRate: t('winRate'),
      runs: t('runs'),
      rounds: t('rounds'),
      fights: t('fights'),
      reachedWon: t('reachedWon'),
      endedHere: t('endedHere'),
      kosPerFight: t('kosPerFight'),
    };
  });

  readonly winRate = computed(() => rate(this.stats().wins, this.stats().runs));
  readonly interval = computed(() => wilsonInterval(this.stats().wins, this.stats().runs));
  readonly avgTurns = computed(() => rate(this.stats().turns, this.stats().battles));
  readonly losses = computed(() => this.stats().runs - this.stats().wins - this.stats().timeouts);
  /** Average fights won per run (runs: how far the player gets). */
  readonly avgFightsWon = computed(() => {
    const s = this.stats();
    return rate(s.stages.reduce((n, st) => n + st.won, 0), s.runs);
  });

  readonly monRows = computed<MonRow[]>(() => {
    this.lang.current();
    return Object.entries(this.stats().mons)
      .map(([key, m]) => {
        const total = Object.values(m.moves).reduce((a, b) => a + b, 0);
        return {
          key,
          dexId: m.dexId,
          name: this.gn.species(m.dexId),
          fights: m.fights,
          kosPerFight: rate(m.kos, m.fights),
          faintRate: rate(m.faints, m.fights),
          hpLeft: rate(m.hpLeft, m.fights),
          topMoves: Object.entries(m.moves)
            .sort((a, b) => b[1] - a[1])
            .slice(0, 3)
            .map(([id, n]) => ({ name: this.gn.move(id), share: rate(n, total) })),
          slot: m.slot,
        };
      })
      .sort((a, b) => a.slot - b.slot || b.fights - a.fights)
      .map(({ slot: _slot, ...row }) => row);
  });

  readonly opponentRows = computed<OpponentRow[]>(() => {
    this.lang.current();
    return Object.values(this.stats().opponents)
      .map((o) => ({ dexId: o.dexId, name: this.gn.species(o.dexId), fights: o.fights, faintRate: rate(o.faints, o.fights) }))
      .sort((a, b) => a.faintRate - b.faintRate || b.fights - a.fights)
      .slice(0, OPPONENT_ROWS);
  });

  readonly outcomeOptions = computed(() => outcomeChart(this.stats(), this.labels(), this.palette()));
  readonly convergenceOptions = computed(() => convergenceChart(this.stats(), this.labels(), this.palette()));
  readonly turnsOptions = computed(() => turnsChart(this.stats(), this.labels(), this.palette()));
  readonly stageOptions = computed(() =>
    stageRateChart(this.stats(), this.sim().summary.stageLabels, this.labels(), this.palette()),
  );
  readonly runEndOptions = computed(() =>
    runEndChart(this.stats(), this.sim().summary.stageLabels, this.labels(), this.palette()),
  );
  readonly kosOptions = computed(() => kosChart(this.monRows(), this.labels(), this.palette()));
  /** Chart height grows with the party (one bar per Pokémon). */
  readonly kosHeight = computed(() => `${Math.max(120, this.monRows().length * 36 + 40)}px`);

  /** "57.3 %" */
  pct(v: number): string {
    return `${(v * 100).toFixed(1)} %`;
  }

  fixed(v: number, digits = 1): string {
    return v.toFixed(digits);
  }

  duration(ms: number): string {
    const s = Math.round(ms / 1000);
    return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${s % 60} s`;
  }

  stageLabel(i: number): string {
    return this.sim().summary.stageLabels[i] ?? String(i + 1);
  }
}
