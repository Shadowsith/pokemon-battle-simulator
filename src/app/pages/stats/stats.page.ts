import { Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonButton, IonContent, IonIcon } from '@ionic/angular/standalone';
import { TranslatePipe } from '@ngx-translate/core';
import { NgxEchartsDirective, provideEchartsCore } from 'ngx-echarts';
import '../../shared/icons';
import { rulesetById } from '../../core/cups/cup-registry';
import { POKEMON_TYPES } from '../../core/models/pokemon.model';
import { BattleStatsService } from '../../core/services/battle-stats.service';
import { GameNameService } from '../../core/services/game-name.service';
import { LanguageService } from '../../core/services/language.service';
import { ThemeService } from '../../core/services/theme.service';
import {
  bucketTotals,
  emptyBucket,
  switchesByType,
  topBy,
  type RankEntry,
  type StatsBucket,
} from '../../core/stats/battle-stats.model';
import { DARK_PALETTE, LIGHT_PALETTE } from '../../shared/charts/chart-theme';
import {
  barHeight,
  radarChart,
  rankingChart,
  recordChart,
  type RankRow,
  type RecordRow,
  type StatsChartLabels,
} from './stats-charts';

/** Which battles the page shows: all, one team's or one challenge's. */
export type StatsScope = 'total' | `team:${string}` | `challenge:${string}`;

/** What the rankings sort by: deployments or damaging hits (efficiency). */
export type StatsMetric = 'uses' | 'hits';

/** Bars per ranking. */
const TOP = 10;
/** Spokes of the type-combination radar. */
const COMBO_SPOKES = 12;

/** The i18n key naming a challenge key ('gyms', 'cup:mono' …). */
export function challengeNameKey(key: string): string {
  if (key.startsWith('cup:')) return rulesetById(key.slice(4))?.nameKey ?? key;
  const keys: Record<string, string> = {
    gyms: 'teamSelect.gymChallenge',
    'elite-four': 'teamSelect.eliteFour',
    'masters-eight': 'teamSelect.mastersEight',
    tournament: 'teamSelect.tournament',
  };
  return keys[key] ?? key;
}

/**
 * Statistiken: the locally recorded battles (NPC / PvP record, per team and
 * per challenge), rankings by deployments and by damaging hits, switches,
 * bag items and finished runs, drawn with ECharts.
 */
@Component({
  selector: 'app-stats',
  standalone: true,
  imports: [IonContent, IonButton, IonIcon, RouterLink, TranslatePipe, NgxEchartsDirective],
  providers: [provideEchartsCore({ echarts: () => import('../../shared/charts/echarts-setup').then((m) => m.echarts) })],
  templateUrl: './stats.page.html',
  styleUrl: './stats.page.scss',
})
export class StatsPage {
  private readonly stats = inject(BattleStatsService);
  private readonly gn = inject(GameNameService);
  private readonly lang = inject(LanguageService);
  private readonly theme = inject(ThemeService);

  readonly scope = signal<StatsScope>('total');
  readonly metric = signal<StatsMetric>('uses');
  readonly metrics: StatsMetric[] = ['uses', 'hits'];
  /** The reset button asks once more before it deletes. */
  readonly confirmReset = signal(false);

  readonly data = this.stats.data;
  readonly since = computed(() => this.formatDate(this.data().since));

  /** Teams and challenges with recorded battles, for the scope picker. */
  readonly teamScopes = computed(() =>
    Object.keys(this.data().byTeam)
      .map((id) => ({ value: `team:${id}` as StatsScope, name: this.data().total.teams[id]?.name || id }))
      .sort((a, b) => a.name.localeCompare(b.name)),
  );
  readonly challengeScopes = computed(() => {
    this.lang.current();
    const keys = new Set([...Object.keys(this.data().byChallenge), ...Object.keys(this.data().runs)]);
    return [...keys]
      .map((key) => ({ value: `challenge:${key}` as StatsScope, name: this.challengeName(key) }))
      .sort((a, b) => a.name.localeCompare(b.name));
  });

  readonly bucket = computed<StatsBucket>(() => {
    const d = this.data();
    const s = this.scope();
    if (s.startsWith('team:')) return d.byTeam[s.slice(5)] ?? emptyBucket();
    if (s.startsWith('challenge:')) return d.byChallenge[s.slice(10)] ?? emptyBucket();
    return d.total;
  });
  readonly isTeamScope = computed(() => this.scope().startsWith('team:'));
  readonly challengeKey = computed(() => {
    const s = this.scope();
    return s.startsWith('challenge:') ? s.slice(10) : null;
  });

  readonly totals = computed(() => bucketTotals(this.bucket()));
  readonly empty = computed(() => bucketTotals(this.data().total).total === 0 && !Object.keys(this.data().runs).length);

  // --- rows ---------------------------------------------------------------

  private readonly palette = computed(() => (this.theme.dark() ? DARK_PALETTE : LIGHT_PALETTE));
  private readonly labels = computed<StatsChartLabels>(() => {
    this.lang.current();
    return { won: this.lang.t('stats.won'), lost: this.lang.t('stats.lost') };
  });
  /** Series name of the rankings for the chosen metric. */
  readonly metricName = computed(() => {
    this.lang.current();
    return this.lang.t(`stats.metric.${this.metric()}`);
  });

  readonly recordRows = computed<RecordRow[]>(() => {
    this.lang.current();
    const b = this.bucket();
    return [
      { name: this.lang.t('stats.npc'), ...b.npc },
      { name: this.lang.t('stats.pvp'), ...b.pvp },
    ];
  });

  readonly teamRecordRows = computed<RecordRow[]>(() =>
    Object.values(this.bucket().teams)
      .map((t) => ({ name: t.name, won: t.npc.won + t.pvp.won, lost: t.npc.lost + t.pvp.lost }))
      .sort((a, b) => b.won + b.lost - (a.won + a.lost))
      .slice(0, TOP),
  );

  readonly teamRows = computed<RankRow[]>(() => {
    const teams = this.bucket().teams;
    const m = this.metric();
    return this.named(topBy(teams, (t) => (m === 'uses' ? t.battles : t.hits), TOP), (id) => teams[id].name);
  });

  readonly monRows = computed<RankRow[]>(() => {
    this.lang.current();
    const m = this.metric();
    return this.named(topBy(this.bucket().tally.mons, (t) => t[m], TOP), (dex) => this.gn.species(Number(dex)));
  });

  readonly comboRows = computed<RankRow[]>(() => {
    this.lang.current();
    const m = this.metric();
    return this.named(topBy(this.bucket().tally.combos, (t) => t[m], COMBO_SPOKES), (k) => this.comboName(k));
  });

  /** Every type as a spoke (also those never used), so the radar keeps its shape. */
  readonly moveTypeRows = computed<RankRow[]>(() => {
    this.lang.current();
    const types = this.bucket().tally.moveTypes;
    const m = this.metric();
    return POKEMON_TYPES.map((t) => ({ name: this.typeName(t), value: types[t]?.[m] ?? 0 }));
  });
  readonly hasMoveTypes = computed(() => this.moveTypeRows().some((r) => r.value > 0));

  readonly moveRows = computed<RankRow[]>(() => {
    this.lang.current();
    const m = this.metric();
    return this.named(topBy(this.bucket().tally.moves, (t) => t[m], TOP), (id) => this.gn.move(id));
  });

  readonly switchMonRows = computed<RankRow[]>(() => {
    this.lang.current();
    return this.named(topBy(this.bucket().tally.mons, (t) => t.switches, TOP), (dex) => this.gn.species(Number(dex)));
  });

  readonly switchTypeRows = computed<RankRow[]>(() => {
    this.lang.current();
    const by = switchesByType(this.bucket().tally.combos);
    return POKEMON_TYPES.map((t) => ({ name: this.typeName(t), value: by[t] ?? 0 }));
  });
  readonly hasSwitchTypes = computed(() => this.switchTypeRows().some((r) => r.value > 0));

  readonly itemRows = computed<RankRow[]>(() => {
    this.lang.current();
    return this.named(topBy(this.bucket().tally.items, (n) => n, TOP), (id) => this.gn.item(id));
  });

  /** Finished runs per challenge (all scopes) or of the chosen challenge. */
  readonly runRows = computed<RecordRow[]>(() => {
    this.lang.current();
    const runs = this.data().runs;
    const only = this.challengeKey();
    return Object.entries(runs)
      .filter(([key]) => !only || key === only)
      .map(([key, wl]) => ({ name: this.challengeName(key), ...wl }))
      .sort((a, b) => b.won + b.lost - (a.won + a.lost));
  });

  // --- chart options -----------------------------------------------------

  readonly recordOptions = computed(() => recordChart(this.recordRows(), this.labels(), this.palette()));
  readonly teamRecordOptions = computed(() => recordChart(this.teamRecordRows(), this.labels(), this.palette()));
  readonly teamOptions = computed(() => rankingChart(this.teamRows(), this.metricName(), this.palette()));
  readonly monOptions = computed(() => rankingChart(this.monRows(), this.metricName(), this.palette()));
  /** Type combinations: a radar from three combinations on, bars below. */
  readonly comboOptions = computed(() =>
    this.comboRows().length >= 3
      ? radarChart(this.comboRows(), this.metricName(), this.palette())
      : rankingChart(this.comboRows(), this.metricName(), this.palette()),
  );
  readonly moveTypeOptions = computed(() => radarChart(this.moveTypeRows(), this.metricName(), this.palette()));
  readonly moveOptions = computed(() => rankingChart(this.moveRows(), this.metricName(), this.palette()));
  readonly switchMonOptions = computed(() =>
    rankingChart(this.switchMonRows(), this.lang.t('stats.metric.switches'), this.palette(), this.palette().series[1]),
  );
  readonly switchTypeOptions = computed(() =>
    radarChart(this.switchTypeRows(), this.lang.t('stats.metric.switches'), this.palette(), this.palette().series[1]),
  );
  readonly itemOptions = computed(() =>
    rankingChart(this.itemRows(), this.lang.t('stats.metric.items'), this.palette(), this.palette().series[2]),
  );
  readonly runOptions = computed(() => recordChart(this.runRows(), this.labels(), this.palette()));

  readonly height = barHeight;

  // --- actions -----------------------------------------------------------

  setScope(value: string): void {
    this.scope.set(value as StatsScope);
  }

  setMetric(m: StatsMetric): void {
    this.metric.set(m);
  }

  reset(): void {
    if (!this.confirmReset()) {
      this.confirmReset.set(true);
      return;
    }
    this.stats.reset();
    this.scope.set('total');
    this.confirmReset.set(false);
  }

  /** "57 %" of won battles; "–" without battles. */
  winRate(won: number, total: number): string {
    return total ? `${Math.round((won / total) * 100)} %` : '–';
  }

  // --- names -------------------------------------------------------------

  challengeName(key: string): string {
    return this.lang.t(challengeNameKey(key));
  }

  private typeName(type: string): string {
    return this.lang.t(`type.${type}`);
  }

  private comboName(key: string): string {
    return key
      .split('/')
      .map((t) => this.typeName(t))
      .join('/');
  }

  private named(entries: RankEntry[], name: (key: string) => string): RankRow[] {
    return entries.map((e) => ({ name: name(e.key), value: e.value }));
  }

  private formatDate(iso: string): string {
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString(this.lang.current());
  }
}
