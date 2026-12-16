/**
 * Local battle statistics (docs/battle-stats-concept.md): plain JSON shapes,
 * kept in localStorage by `BattleStatsService`. Angular-free, so the
 * recorder, the store and the charts share them without DI.
 *
 * "Uses" count every deployment once (a send-out, a move used), never time
 * on the field; "hits" count every time a Pokémon / type / move dealt damage
 * to an opponent (the efficiency rankings).
 */

/** Current shape version; a stored blob with another version is dropped. */
export const BATTLE_STATS_VERSION = 1;

/** Won / lost battles (or runs). */
export interface WinLoss {
  won: number;
  lost: number;
}

/** A Pokémon or a type combination: deployed, dealt damage, switched out. */
export interface MonTally {
  uses: number;
  hits: number;
  switches: number;
}

/** A move or a move type: used, dealt damage. */
export interface MoveTally {
  uses: number;
  hits: number;
}

/** What happened in battles, summed. */
export interface BattleTally {
  /** Keyed by dex number. */
  mons: Record<string, MonTally>;
  /** Keyed by {@link typeComboKey} ("Fire/Flying", "Water"). */
  combos: Record<string, MonTally>;
  /** Keyed by move type ("Fire"). */
  moveTypes: Record<string, MoveTally>;
  /** Keyed by @pkmn/sim move id. */
  moves: Record<string, MoveTally>;
  /** Bag item id → uses. */
  items: Record<string, number>;
}

/** One of the player's saved teams within a bucket. */
export interface TeamTally {
  /** The team's name when it last fought (teams can be renamed or deleted). */
  name: string;
  /** Battles fought with it. */
  battles: number;
  /** Damaging hits its Pokémon dealt. */
  hits: number;
  npc: WinLoss;
  pvp: WinLoss;
}

/** Every number of one scope (all battles, one team or one challenge). */
export interface StatsBucket {
  npc: WinLoss;
  pvp: WinLoss;
  /** Keyed by team id. */
  teams: Record<string, TeamTally>;
  tally: BattleTally;
}

/** The whole stored statistics. */
export interface BattleStatsData {
  version: number;
  /** ISO date of the first recorded battle (or of the last reset). */
  since: string;
  total: StatsBucket;
  /** Per team id. */
  byTeam: Record<string, StatsBucket>;
  /** Per challenge key ({@link ChallengeKey}). */
  byChallenge: Record<string, StatsBucket>;
  /** Finished runs per challenge key: run won (every fight) / lost. */
  runs: Record<string, WinLoss>;
}

/**
 * Where a battle belongs: 'gyms', 'elite-four', 'masters-eight', 'tournament'
 * or `cup:<rulesetId>`; null for battles outside a challenge (random,
 * Custom Battle, PvP).
 */
export type ChallengeKey = string;

/** NPC battle (also coop against an NPC) or PvP battle. */
export type BattleKind = 'npc' | 'pvp';

/** One finished battle, as the recorder hands it to the store. */
export interface BattleRecord {
  kind: BattleKind;
  won: boolean;
  team: { id: string; name: string } | null;
  challenge: ChallengeKey | null;
  tally: BattleTally;
}

export function emptyTally(): BattleTally {
  return { mons: {}, combos: {}, moveTypes: {}, moves: {}, items: {} };
}

export function emptyBucket(): StatsBucket {
  return { npc: { won: 0, lost: 0 }, pvp: { won: 0, lost: 0 }, teams: {}, tally: emptyTally() };
}

export function emptyStats(now = new Date()): BattleStatsData {
  return { version: BATTLE_STATS_VERSION, since: now.toISOString(), total: emptyBucket(), byTeam: {}, byChallenge: {}, runs: {} };
}

/** "Fire" for "fire" (battle Pokémon carry lowercase types, moves and the i18n keys capitalised ones). */
export function typeName(type: string): string {
  return type.charAt(0).toUpperCase() + type.slice(1).toLowerCase();
}

/** "Fire/Flying" for a dual type, "Water" for a mono type (types in dex order). */
export function typeComboKey(types: readonly string[]): string {
  return types.filter(Boolean).slice(0, 2).map(typeName).join('/') || 'Normal';
}

/** The challenge key of a cup ruleset. */
export function cupChallengeKey(rulesetId: string): ChallengeKey {
  return `cup:${rulesetId}`;
}

/** All battles won / lost / fought in a bucket (NPC + PvP). */
export function bucketTotals(b: StatsBucket): { won: number; lost: number; total: number } {
  const won = b.npc.won + b.pvp.won;
  const lost = b.npc.lost + b.pvp.lost;
  return { won, lost, total: won + lost };
}

// --- adding -----------------------------------------------------------------

function addMon(into: Record<string, MonTally>, from: Record<string, MonTally>): void {
  for (const [k, v] of Object.entries(from)) {
    const t = (into[k] ??= { uses: 0, hits: 0, switches: 0 });
    t.uses += v.uses;
    t.hits += v.hits;
    t.switches += v.switches;
  }
}

function addMove(into: Record<string, MoveTally>, from: Record<string, MoveTally>): void {
  for (const [k, v] of Object.entries(from)) {
    const t = (into[k] ??= { uses: 0, hits: 0 });
    t.uses += v.uses;
    t.hits += v.hits;
  }
}

/** Adds `from` onto `into` (mutates `into`). */
export function addTally(into: BattleTally, from: BattleTally): void {
  addMon(into.mons, from.mons);
  addMon(into.combos, from.combos);
  addMove(into.moveTypes, from.moveTypes);
  addMove(into.moves, from.moves);
  for (const [k, n] of Object.entries(from.items)) into.items[k] = (into.items[k] ?? 0) + n;
}

/** Damaging hits of one battle (the team's efficiency). */
export function tallyHits(t: BattleTally): number {
  return Object.values(t.mons).reduce((n, m) => n + m.hits, 0);
}

/** Adds one battle to a bucket (mutates it). */
export function addRecord(bucket: StatsBucket, r: BattleRecord): void {
  const wl = bucket[r.kind];
  if (r.won) wl.won++;
  else wl.lost++;
  if (r.team) {
    const t = (bucket.teams[r.team.id] ??= {
      name: r.team.name,
      battles: 0,
      hits: 0,
      npc: { won: 0, lost: 0 },
      pvp: { won: 0, lost: 0 },
    });
    t.name = r.team.name;
    t.battles++;
    t.hits += tallyHits(r.tally);
    if (r.won) t[r.kind].won++;
    else t[r.kind].lost++;
  }
  addTally(bucket.tally, r.tally);
}

/** Adds one battle to every scope it belongs to (returns a new object). */
export function applyRecord(data: BattleStatsData, r: BattleRecord): BattleStatsData {
  const next: BattleStatsData = structuredClone(data);
  addRecord(next.total, r);
  if (r.team) addRecord((next.byTeam[r.team.id] ??= emptyBucket()), r);
  if (r.challenge) addRecord((next.byChallenge[r.challenge] ??= emptyBucket()), r);
  return next;
}

/** Records a finished run of a challenge (returns a new object). */
export function applyRun(data: BattleStatsData, challenge: ChallengeKey, won: boolean): BattleStatsData {
  const next: BattleStatsData = structuredClone(data);
  const wl = (next.runs[challenge] ??= { won: 0, lost: 0 });
  if (won) wl.won++;
  else wl.lost++;
  return next;
}

// --- sanitizing -------------------------------------------------------------

type Raw = Record<string, unknown>;

const isObj = (v: unknown): v is Raw => !!v && typeof v === 'object' && !Array.isArray(v);
const count = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0);

function wl(v: unknown): WinLoss {
  const o = isObj(v) ? v : {};
  return { won: count(o['won']), lost: count(o['lost']) };
}

function record<T>(v: unknown, map: (x: unknown) => T): Record<string, T> {
  const out: Record<string, T> = {};
  if (!isObj(v)) return out;
  for (const [k, x] of Object.entries(v)) out[k] = map(x);
  return out;
}

function monTally(v: unknown): MonTally {
  const o = isObj(v) ? v : {};
  return { uses: count(o['uses']), hits: count(o['hits']), switches: count(o['switches']) };
}

function moveTally(v: unknown): MoveTally {
  const o = isObj(v) ? v : {};
  return { uses: count(o['uses']), hits: count(o['hits']) };
}

function tally(v: unknown): BattleTally {
  const o = isObj(v) ? v : {};
  return {
    mons: record(o['mons'], monTally),
    combos: record(o['combos'], monTally),
    moveTypes: record(o['moveTypes'], moveTally),
    moves: record(o['moves'], moveTally),
    items: record(o['items'], count),
  };
}

function teamTally(v: unknown): TeamTally {
  const o = isObj(v) ? v : {};
  return {
    name: typeof o['name'] === 'string' ? o['name'] : '',
    battles: count(o['battles']),
    hits: count(o['hits']),
    npc: wl(o['npc']),
    pvp: wl(o['pvp']),
  };
}

function bucket(v: unknown): StatsBucket {
  const o = isObj(v) ? v : {};
  return { npc: wl(o['npc']), pvp: wl(o['pvp']), teams: record(o['teams'], teamTally), tally: tally(o['tally']) };
}

/** A stored blob read back: unknown versions start over, broken fields read as 0. */
export function sanitizeBattleStats(raw: unknown, now = new Date()): BattleStatsData {
  if (!isObj(raw) || raw['version'] !== BATTLE_STATS_VERSION) return emptyStats(now);
  return {
    version: BATTLE_STATS_VERSION,
    since: typeof raw['since'] === 'string' ? raw['since'] : now.toISOString(),
    total: bucket(raw['total']),
    byTeam: record(raw['byTeam'], bucket),
    byChallenge: record(raw['byChallenge'], bucket),
    runs: record(raw['runs'], wl),
  };
}

// --- rankings ---------------------------------------------------------------

/** One ranked entry. */
export interface RankEntry {
  key: string;
  value: number;
}

/** The `limit` largest values (ties by key), zero values left out. */
export function topBy<T>(entries: Record<string, T>, value: (t: T) => number, limit = 10): RankEntry[] {
  return Object.entries(entries)
    .map(([key, t]) => ({ key, value: value(t) }))
    .filter((e) => e.value > 0)
    .sort((a, b) => b.value - a.value || a.key.localeCompare(b.key))
    .slice(0, limit);
}

/** Single types of the switched-out Pokémon (a dual type counts for both). */
export function switchesByType(combos: Record<string, MonTally>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [key, t] of Object.entries(combos)) {
    if (!t.switches) continue;
    for (const type of key.split('/')) out[type] = (out[type] ?? 0) + t.switches;
  }
  return out;
}
