import { TournamentBracket } from '../battle/tournament-bracket';
import { Tournament, TournamentEntrant, defaultTournamentConfig, seatEntrantId } from '../models/tournament.model';
import { sanitizeTournament } from '../services/tournament.service';
import { TournamentRun, matchKey } from './tournament-run';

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
  name: `Spieler ${seat}`,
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

function tournament(size: 4 | 8 | 16, humans: number, seed = 1): Tournament {
  const entrants = [...Array.from({ length: humans }, (_, i) => human(i)), ...Array.from({ length: size - humans }, (_, i) => npc(i))];
  const rounds = TournamentBracket.create(
    entrants.map((e) => e.id),
    seeded(seed),
    entrants.filter((e) => e.isPlayer).map((e) => e.id),
  ).toJSON();
  return { config: { ...defaultTournamentConfig(), size }, entrants, rounds, status: 'active', lostTo: null };
}

/** Every human wins every NPC match until only PvP matches are left. */
function winThroughNpc(run: TournamentRun, humans: number): void {
  for (let guard = 0; guard < 20; guard++) {
    let progressed = false;
    for (let seat = 0; seat < humans; seat++) {
      const ref = run.openMatch(seat);
      if (ref && !run.pvpMatch(seat)) {
        run.report(seat, ref.round, ref.index, true);
        progressed = true;
      }
    }
    if (!progressed) return;
  }
}

describe('TournamentRun', () => {
  it('decides the NPC-only matches at once and leaves both players a match each', () => {
    const run = new TournamentRun(tournament(8, 2), seeded(2));
    expect(run.openMatch(0)?.round).toBe(0);
    expect(run.openMatch(1)?.round).toBe(0);
    expect(run.state.tournament.rounds[0].filter((m) => m.winner !== null).length).toBe(2);
    expect(run.state.running).toEqual([]);
  });

  it('lets the players advance independently and meet only in the final', () => {
    for (const size of [4, 8, 16] as const) {
      const run = new TournamentRun(tournament(size, 2, size), seeded(3));
      const rounds = run.state.tournament.rounds.length;
      // seat 0 runs ahead to the final while seat 1 has not played yet
      for (let r = 0; r < rounds - 1; r++) {
        const ref = run.openMatch(0)!;
        expect(ref.round).toBe(r);
        expect(run.report(0, ref.round, ref.index, true)).toBe(true);
      }
      expect(run.openMatch(0)).toBeNull(); // waits for seat 1's half
      winThroughNpc(run, 2);
      const final = run.pvpMatch(0)!;
      expect(final.round).toBe(rounds - 1);
    }
  });

  it('ignores a foreign, stale or repeated report', () => {
    const run = new TournamentRun(tournament(8, 2), seeded(4));
    const mine = run.openMatch(1)!;
    expect(run.report(0, mine.round, mine.index, true)).toBe(false);
    expect(run.report(1, mine.round, mine.index, true)).toBe(true);
    expect(run.report(1, mine.round, mine.index, true)).toBe(false);
    expect(run.report(1, 9, 9, true)).toBe(false);
  });

  it('starts a PvP match only once both seats asked, and records its winner', () => {
    const run = new TournamentRun(tournament(4, 2), seeded(5));
    winThroughNpc(run, 2);
    const f = run.pvpMatch(0)!;
    expect(run.report(0, f.round, f.index, true)).toBe(false); // no NPC match
    expect(run.votePvp(0, f.round, f.index)).toBe(false);
    expect(run.votePvp(1, f.round, f.index)).toBe(true);
    expect(run.state.running).toEqual([matchKey(f.round, f.index)]);
    // A third vote changes nothing; the match is already running.
    expect(run.votePvp(0, f.round, f.index)).toBe(false);
    expect(run.recordPvp(f.round, f.index, 1)).toBe(true);
    expect(run.state.running).toEqual([]);
    expect(run.isFinished()).toBe(true);
    expect(
      TournamentBracket.from(run.state.tournament.rounds, new Set(run.state.tournament.entrants.map((e) => e.id)))?.champion(),
    ).toBe(seatEntrantId(1));
  });

  it('supports 3, 4, 8 and 16 humans with PvP matches in early rounds', () => {
    for (const [size, humans] of [[4, 3], [8, 4], [8, 8], [16, 16]] as const) {
      const run = new TournamentRun(tournament(size, humans, humans * 7 + size), seeded(8));
      // With humans > size/2 some round-0 matches are human vs human.
      const pvpRound0 = humans > size / 2;
      if (pvpRound0) {
        const pvp = run.pvpMatch(0);
        expect(pvp).not.toBeNull();
        expect(pvp!.round).toBe(0);
      }
      winThroughNpc(run, humans);
      // Nobody is out before playing; the bracket still resolves once all humans are decided.
      expect(run.isFinished()).toBe(false);
    }
  });

  it('runs two PvP matches at the same time with separate votes', () => {
    // 8 humans in an 8 bracket: sections are single slots, so round 0 is all PvP.
    const run = new TournamentRun(tournament(8, 8, 42), seeded(9));
    const seatsOf = (ref: { match: { a: string | null; b: string | null } }) =>
      [ref.match.a!, ref.match.b!].map((id) => Number(id.slice(4)));
    const p0 = run.pvpMatch(0)!;
    const other = [1, 2, 3, 4, 5, 6, 7].find((s) => {
      const p = run.pvpMatch(s)!;
      return matchKey(p.round, p.index) !== matchKey(p0.round, p0.index);
    })!;
    const p1 = run.pvpMatch(other)!;
    expect(p0.round).toBe(0);
    expect(p1.round).toBe(0);
    // Vote both matches fully: both run at the same time.
    for (const s of seatsOf(p0)) expect(run.votePvp(s, p0.round, p0.index)).toBe(s === seatsOf(p0)[1]);
    for (const s of seatsOf(p1)) run.votePvp(s, p1.round, p1.index);
    expect(run.state.running).toEqual([matchKey(p0.round, p0.index), matchKey(p1.round, p1.index)]);
    // Recording one leaves the other running; the winner may already have a next match.
    expect(run.recordPvp(p0.round, p0.index, seatsOf(p0)[0])).toBe(true);
    expect(run.state.running).toEqual([matchKey(p1.round, p1.index)]);
    expect(run.recordPvp(p1.round, p1.index, seatsOf(p1)[0])).toBe(true);
    expect(run.state.running).toEqual([]);
  });

  it('ignores a vote for a foreign or stale match', () => {
    // 4 humans in a 4 bracket: every round-0 match is PvP.
    const run = new TournamentRun(tournament(4, 4, 3), seeded(10));
    const p = run.pvpMatch(0)!;
    const inMatch = [p.match.a!, p.match.b!].map((id) => Number(id.slice(4)));
    const outsider = [0, 1, 2, 3].find((s) => !inMatch.includes(s))!;
    expect(run.votePvp(outsider, p.round, p.index)).toBe(false); // not this seat's match
    expect(run.votePvp(0, 9, 9)).toBe(false); // stale
    expect(run.state.running).toEqual([]);
    // An NPC match is no PvP vote either.
    const mixed = new TournamentRun(tournament(8, 2), seeded(4));
    const ref = mixed.openMatch(0)!;
    expect(mixed.votePvp(0, ref.round, ref.index)).toBe(false);
  });

  it('counts a forfeit as a loss and resolves the bracket once all humans are out', () => {
    const run = new TournamentRun(tournament(8, 2), seeded(6));
    const ref = run.openMatch(0)!;
    run.report(0, ref.round, ref.index, false);
    expect(run.isFinished()).toBe(false);
    expect(run.forfeit(1)).toBe(true);
    expect(run.isFinished()).toBe(true);
    expect(run.forfeit(1)).toBe(false);
  });

  it('forfeits a running PvP battle: the other seat wins and the match stops running', () => {
    const run = new TournamentRun(tournament(4, 2), seeded(11));
    winThroughNpc(run, 2);
    const f = run.pvpMatch(0)!;
    run.votePvp(0, f.round, f.index);
    run.votePvp(1, f.round, f.index);
    expect(run.state.running).toEqual([matchKey(f.round, f.index)]);
    expect(run.forfeit(1)).toBe(true);
    expect(run.state.running).toEqual([]);
    expect(run.isFinished()).toBe(true);
    expect(run.state.tournament.rounds.at(-1)![0].winner).toBe(seatEntrantId(0));
  });

  it('broadcasts a state the guest accepts as a multiplayer tournament', () => {
    const run = new TournamentRun(tournament(8, 3), seeded(7));
    const ids = [0, 1, 2].map(seatEntrantId);
    const received = sanitizeTournament(JSON.parse(JSON.stringify(run.state.tournament)), ids);
    expect(received?.rounds).toEqual(run.state.tournament.rounds);
    expect(received?.entrants.filter((e) => e.isPlayer).map((e) => e.id)).toEqual(ids);
    expect(sanitizeTournament(JSON.parse(JSON.stringify(run.state.tournament)))).toBeNull(); // no single-player entrant
  });
});
