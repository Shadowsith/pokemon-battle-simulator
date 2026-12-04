import { TournamentBracket } from '../battle/tournament-bracket';
import { Tournament, TournamentEntrant, defaultTournamentConfig, seatEntrantId } from '../models/tournament.model';
import { sanitizeTournament } from '../services/tournament.service';
import { TournamentRun } from './tournament-run';

/** Deterministic rng (mulberry32). */
function seeded(seed: number): () => number {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const human = (seat: number): TournamentEntrant => ({
  id: seatEntrantId(seat),
  name: seat === 0 ? 'Host' : 'Gast',
  trainerId: seat === 0 ? 'red' : 'blue',
  isPlayer: true,
  team: [],
  strength: 0,
});

const npc = (i: number): TournamentEntrant => ({
  id: `npc${i}`,
  name: `Trainer ${i}`,
  trainerId: 'lass',
  isPlayer: false,
  team: [{ speciesNum: 6, name: 'Glurak', types: ['Fire', 'Flying'], moves: ['flamethrower'], item: null }],
  strength: 2000 + i * 10,
});

function tournament(size: 4 | 8 | 16, seed = 1): Tournament {
  const entrants = [human(0), human(1), ...Array.from({ length: size - 2 }, (_, i) => npc(i))];
  const rounds = TournamentBracket.create(
    entrants.map((e) => e.id),
    seeded(seed),
    [seatEntrantId(0), seatEntrantId(1)],
  ).toJSON();
  return { config: { ...defaultTournamentConfig(), size }, entrants, rounds, status: 'active', lostTo: null };
}

/** Both players win every NPC match until only the final is left. */
function winToFinal(run: TournamentRun): void {
  for (let guard = 0; guard < 10 && !run.finalMatch(); guard++) {
    for (const seat of [0, 1]) {
      const ref = run.openMatch(seat);
      if (ref) run.report(seat, ref.round, ref.index, true);
    }
  }
}

describe('TournamentRun', () => {
  it('decides the NPC-only matches at once and leaves both players a match each', () => {
    const run = new TournamentRun(tournament(8), seeded(2));
    expect(run.openMatch(0)?.round).toBe(0);
    expect(run.openMatch(1)?.round).toBe(0);
    expect(run.state.rounds[0].filter((m) => m.winner !== null).length).toBe(2);
  });

  it('lets the players advance independently and meet only in the final', () => {
    for (const size of [4, 8, 16] as const) {
      const run = new TournamentRun(tournament(size, size), seeded(3));
      const rounds = run.state.rounds.length;
      // seat 0 runs ahead to the final while seat 1 has not played yet
      for (let r = 0; r < rounds - 1; r++) {
        const ref = run.openMatch(0)!;
        expect(ref.round).toBe(r);
        expect(run.report(0, ref.round, ref.index, true)).toBe(true);
      }
      expect(run.openMatch(0)).toBeNull(); // waits for seat 1's half
      winToFinal(run);
      const final = run.finalMatch()!;
      expect(final.round).toBe(rounds - 1);
    }
  });

  it('ignores a foreign, stale or repeated report', () => {
    const run = new TournamentRun(tournament(8), seeded(4));
    const mine = run.openMatch(1)!;
    expect(run.report(0, mine.round, mine.index, true)).toBe(false);
    expect(run.report(1, mine.round, mine.index, true)).toBe(true);
    expect(run.report(1, mine.round, mine.index, true)).toBe(false);
    expect(run.report(1, 9, 9, true)).toBe(false);
  });

  it('starts the final only once both players asked, and records its winner', () => {
    const run = new TournamentRun(tournament(4), seeded(5));
    winToFinal(run);
    const f = run.finalMatch()!;
    expect(run.report(0, f.round, f.index, true)).toBe(false); // the final is no NPC match
    expect(run.voteFinal(0, f.round, f.index)).toBe(false);
    expect(run.voteFinal(1, f.round, f.index)).toBe(true);
    expect(run.recordFinal(f.round, f.index, 1)).toBe(true);
    expect(run.isFinished()).toBe(true);
    expect(TournamentBracket.from(run.state.rounds, new Set(run.state.entrants.map((e) => e.id)))?.champion()).toBe(
      seatEntrantId(1),
    );
  });

  it('counts a forfeit as a loss and resolves the bracket once both players are out', () => {
    const run = new TournamentRun(tournament(8), seeded(6));
    const ref = run.openMatch(0)!;
    run.report(0, ref.round, ref.index, false);
    expect(run.isFinished()).toBe(false);
    expect(run.forfeit(1)).toBe(true);
    expect(run.isFinished()).toBe(true);
    expect(run.forfeit(1)).toBe(false);
  });

  it('broadcasts a state the guest accepts as a two-player tournament', () => {
    const run = new TournamentRun(tournament(8), seeded(7));
    const ids = [seatEntrantId(0), seatEntrantId(1)];
    const received = sanitizeTournament(JSON.parse(JSON.stringify(run.state)), ids);
    expect(received?.rounds).toEqual(run.state.rounds);
    expect(received?.entrants.filter((e) => e.isPlayer).map((e) => e.id)).toEqual(ids);
    expect(sanitizeTournament(JSON.parse(JSON.stringify(run.state)))).toBeNull(); // no single-player entrant
  });
});
