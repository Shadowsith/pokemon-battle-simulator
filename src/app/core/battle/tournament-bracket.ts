/** One knockout match. `a` / `b` stay null until the feeding matches are decided. */
export interface TournamentMatch {
  a: string | null;
  b: string | null;
  winner: string | null;
}

/** Where a match sits in the bracket. */
export interface MatchRef {
  round: number;
  index: number;
  match: TournamentMatch;
}

export type Rng = () => number;

/**
 * How strongly team strength decides an instant NPC-vs-NPC result:
 * P(A wins) = sA^k / (sA^k + sB^k). Higher = fewer upsets.
 */
const STRENGTH_EXPONENT = 4;

/**
 * A single-elimination bracket over entrant ids (pure, Angular-free). Round 0
 * holds size/2 matches, every later round half as many; the winner of match i
 * moves into slot `a` (even i) or `b` (odd i) of match i/2 in the next round.
 */
export class TournamentBracket {
  private constructor(private readonly _rounds: TournamentMatch[][]) {}

  /**
   * Shuffled bracket; `ids.length` must be a power of two (>= 2). The `spread`
   * ids (the human players) are placed so they meet as late as possible: the
   * bracket is split into `k = 2^ceil(log2 h)` equal sections (each one subtree
   * of the bracket) and every spread id gets a different random section and a
   * random slot inside it. With two ids the sections are the two halves; with
   * h > size/2 they are single slots, so round-0 pairings cannot be avoided.
   * Throws when an id is unknown, appears twice, or h > size.
   */
  static create(ids: readonly string[], rng: Rng = Math.random, spread: readonly string[] = []): TournamentBracket {
    const n = ids.length;
    if (n < 2 || (n & (n - 1)) !== 0) throw new Error(`bracket size must be a power of two, got ${n}`);
    const h = new Set(spread).size;
    if (h !== spread.length || spread.some((id) => !ids.includes(id)) || h > n)
      throw new Error('spread: distinct known ids, at most one per slot');
    const shuffle = <T>(list: T[]): T[] => {
      for (let i = list.length - 1; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1));
        [list[i], list[j]] = [list[j], list[i]];
      }
      return list;
    };
    const rest = shuffle(ids.filter((id) => !spread.includes(id)));
    const order: (string | null)[] = new Array(n).fill(null);
    if (h > 0) {
      const k = 2 ** Math.ceil(Math.log2(h));
      const sectionSize = n / k;
      const sections = shuffle(Array.from({ length: k }, (_, i) => i));
      spread.forEach((id, i) => {
        order[sections[i] * sectionSize + Math.floor(rng() * sectionSize)] = id;
      });
    }
    for (let i = 0; i < n; i++) if (order[i] === null) order[i] = rest.shift()!;
    const rounds: TournamentMatch[][] = [];
    for (let size = n / 2; size >= 1; size /= 2) {
      rounds.push(Array.from({ length: size }, () => ({ a: null, b: null, winner: null })));
    }
    rounds[0].forEach((m, i) => {
      m.a = order[2 * i];
      m.b = order[2 * i + 1];
    });
    return new TournamentBracket(rounds);
  }

  /**
   * Rebuilds a bracket from stored data. Returns null unless the shape is a
   * valid bracket whose ids are all in `ids`.
   */
  static from(raw: unknown, ids: ReadonlySet<string>): TournamentBracket | null {
    if (!Array.isArray(raw) || !raw.length) return null;
    const okId = (v: unknown): v is string | null => v === null || (typeof v === 'string' && ids.has(v));
    const rounds: TournamentMatch[][] = [];
    let expected = 2 ** (raw.length - 1);
    for (const round of raw) {
      if (!Array.isArray(round) || round.length !== expected) return null;
      const matches: TournamentMatch[] = [];
      for (const m of round as unknown[]) {
        const o = (m ?? {}) as Record<string, unknown>;
        const a = o['a'] ?? null;
        const b = o['b'] ?? null;
        const winner = o['winner'] ?? null;
        if (!okId(a) || !okId(b) || !okId(winner)) return null;
        if (winner !== null && winner !== a && winner !== b) return null;
        matches.push({ a, b, winner });
      }
      rounds.push(matches);
      expected /= 2;
    }
    return new TournamentBracket(rounds);
  }

  get rounds(): readonly (readonly Readonly<TournamentMatch>[])[] {
    return this._rounds;
  }

  get roundCount(): number {
    return this._rounds.length;
  }

  /** Plain JSON copy for persistence. */
  toJSON(): TournamentMatch[][] {
    return this._rounds.map((r) => r.map((m) => ({ ...m })));
  }

  /** The undecided match `id` is set to play in, or null (out, waiting or champion). */
  openMatch(id: string): MatchRef | null {
    for (let round = 0; round < this._rounds.length; round++) {
      const index = this._rounds[round].findIndex(
        (m) => m.winner === null && m.a !== null && m.b !== null && (m.a === id || m.b === id)
      );
      if (index >= 0) return { round, index, match: this._rounds[round][index] };
    }
    return null;
  }

  /** Decides a match and moves the winner into the next round. */
  record(round: number, index: number, winnerId: string): void {
    const m = this._rounds[round]?.[index];
    if (!m || m.winner !== null || (winnerId !== m.a && winnerId !== m.b)) return;
    m.winner = winnerId;
    const next = this._rounds[round + 1]?.[Math.floor(index / 2)];
    if (!next) return;
    if (index % 2 === 0) next.a = winnerId;
    else next.b = winnerId;
  }

  /**
   * Gives every open match of `round` an instant result, weighted by team
   * strength. Matches involving an id in `except` (the human players) are left alone.
   */
  resolveRound(
    round: number,
    strength: (id: string) => number,
    rng: Rng = Math.random,
    except: ReadonlySet<string> = new Set()
  ): void {
    this._rounds[round]?.forEach((m, index) => {
      if (m.winner !== null || m.a === null || m.b === null || except.has(m.a) || except.has(m.b)) return;
      const sa = Math.max(1, strength(m.a)) ** STRENGTH_EXPONENT;
      const sb = Math.max(1, strength(m.b)) ** STRENGTH_EXPONENT;
      this.record(round, index, rng() < sa / (sa + sb) ? m.a : m.b);
    });
  }

  /**
   * Resolves every match whose two entrants are known, round by round, except
   * those involving `except`. With an empty set the bracket ends with a champion.
   */
  resolveAll(strength: (id: string) => number, rng: Rng = Math.random, except: ReadonlySet<string> = new Set()): void {
    for (let round = 0; round < this._rounds.length; round++) this.resolveRound(round, strength, rng, except);
  }

  /** Who knocked `id` out (the winner of the match `id` lost), or null while `id` is still in. */
  knockedOutBy(id: string): string | null {
    for (const round of this._rounds) {
      const m = round.find((x) => x.winner !== null && x.winner !== id && (x.a === id || x.b === id));
      if (m) return m.winner;
    }
    return null;
  }

  /** The tournament winner once the final is decided, else null. */
  champion(): string | null {
    return this._rounds[this._rounds.length - 1][0].winner;
  }

  isFinished(): boolean {
    return this.champion() !== null;
  }
}
