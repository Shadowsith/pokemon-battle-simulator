import { MatchRef, Rng, TournamentBracket } from '../battle/tournament-bracket';
import { Tournament, seatEntrantId, seatFromEntrantId } from '../models/tournament.model';

/** The tournament state as broadcast: the bracket plus which PvP matches are running ("round:index"). */
export interface MpTournamentState {
  tournament: Tournament;
  running: string[];
}

/** The bracket key of a match ("round:index"). */
export function matchKey(round: number, index: number): string {
  return `${round}:${index}`;
}

/**
 * A multiplayer tournament on the host (docs/tournament-concept.md, parts B/C):
 * any number of human seats (entrants "seat0"…"seatN", spread over the bracket)
 * fight their NPC matches on their own devices and report the outcome; NPC-vs-NPC
 * matches are decided here as soon as both entrants are known; human-vs-human
 * matches (possible in any round) are PvP battles the host starts once both
 * seats asked for it. Plain class: the session service feeds it messages and
 * broadcasts `state`.
 */
export class TournamentRun {
  private readonly bracket: TournamentBracket;
  /** The human seats of this tournament, from the entrants. */
  private readonly seats: readonly number[];
  /** PvP votes per match key; a match is running once both its seats voted. */
  private readonly votes = new Map<string, Set<number>>();
  private readonly running = new Set<string>();

  constructor(
    private readonly tournament: Tournament,
    private readonly rng: Rng = Math.random,
  ) {
    const bracket = TournamentBracket.from(tournament.rounds, new Set(tournament.entrants.map((e) => e.id)));
    if (!bracket) throw new Error('invalid tournament bracket');
    this.bracket = bracket;
    this.seats = tournament.entrants
      .map((e) => (e.isPlayer ? seatFromEntrantId(e.id) : null))
      .filter((s): s is number => s !== null);
    this.resolve();
  }

  /** The state as it is broadcast (entrants + current bracket + running PvP matches). */
  get state(): MpTournamentState {
    return { tournament: { ...this.tournament, rounds: this.bracket.toJSON() }, running: [...this.running] };
  }

  /** The open match of `seat`, or null (out, waiting for an opponent, or champion). */
  openMatch(seat: number): MatchRef | null {
    return this.bracket.openMatch(seatEntrantId(seat));
  }

  /** The open match of `seat` when its opponent is human too (a PvP match), or null. */
  pvpMatch(seat: number): MatchRef | null {
    const ref = this.openMatch(seat);
    return ref && this.isHuman(ref.match.a) && this.isHuman(ref.match.b) ? ref : null;
  }

  isFinished(): boolean {
    return this.bracket.isFinished();
  }

  /**
   * The outcome of `seat`'s NPC match, played on that seat's device. Only that
   * seat's current open match against an NPC counts, so a stale, repeated or
   * foreign report changes nothing (false).
   */
  report(seat: number, round: number, index: number, won: boolean): boolean {
    const ref = this.openMatch(seat);
    if (!ref || ref.round !== round || ref.index !== index) return false;
    const me = seatEntrantId(seat);
    const foe = ref.match.a === me ? ref.match.b! : ref.match.a!;
    if (this.isHuman(foe)) return false; // human vs human goes through votePvp/recordPvp
    this.bracket.record(round, index, won ? me : foe);
    this.resolve();
    return true;
  }

  /**
   * `seat` asks to start its human-vs-human match; true once both seats of that
   * match did (the host then starts the battle and the match counts as running).
   * Only the seat's own open PvP match counts.
   */
  votePvp(seat: number, round: number, index: number): boolean {
    const ref = this.pvpMatch(seat);
    if (!ref || ref.round !== round || ref.index !== index) return false;
    const key = matchKey(round, index);
    if (this.running.has(key)) return false; // already started
    const votes = this.votes.get(key) ?? new Set<number>();
    votes.add(seat);
    this.votes.set(key, votes);
    const players = [ref.match.a!, ref.match.b!].map((id) => seatFromEntrantId(id)!);
    if (!players.every((s) => votes.has(s))) return false;
    this.votes.delete(key);
    this.running.add(key);
    return true;
  }

  /** The outcome of a running PvP match (decided by the host's battle engine). */
  recordPvp(round: number, index: number, winnerSeat: number): boolean {
    const key = matchKey(round, index);
    if (!this.running.has(key)) return false;
    const ref = this.bracket.openMatch(seatEntrantId(winnerSeat));
    if (!ref || ref.round !== round || ref.index !== index) return false;
    this.running.delete(key);
    this.bracket.record(round, index, seatEntrantId(winnerSeat));
    this.resolve();
    return true;
  }

  /** `seat` gives up (a lost guest): its open match counts as lost, PvP included. */
  forfeit(seat: number): boolean {
    const ref = this.openMatch(seat);
    if (!ref) return false;
    const me = seatEntrantId(seat);
    const foe = ref.match.a === me ? ref.match.b! : ref.match.a!;
    const key = matchKey(ref.round, ref.index);
    this.running.delete(key);
    this.votes.delete(key);
    this.bracket.record(ref.round, ref.index, foe);
    this.resolve();
    return true;
  }

  private isHuman(id: string | null): boolean {
    return !!id && seatFromEntrantId(id) !== null;
  }

  /**
   * Decides every NPC-only match whose entrants are known; once no human is
   * left in the bracket, the rest of it too, so a champion is always shown.
   */
  private resolve(): void {
    const stillIn = new Set(
      this.seats.map(seatEntrantId).filter((id) => this.bracket.knockedOutBy(id) === null),
    );
    const strength = (id: string) => this.tournament.entrants.find((e) => e.id === id)?.strength ?? 0;
    this.bracket.resolveAll(strength, this.rng, stillIn);
  }
}
