import { MatchRef, Rng, TournamentBracket } from '../battle/tournament-bracket';
import { Tournament, seatEntrantId } from '../models/tournament.model';

/** The two seats of a multiplayer tournament. */
export const TOURNAMENT_SEATS = [0, 1] as const;

/**
 * A multiplayer tournament on the host (docs/tournament-concept.md, part B):
 * both players (entrants "seat0" / "seat1", in opposite halves) fight their
 * NPC matches on their own devices and report the outcome; NPC-vs-NPC matches
 * are decided here as soon as both entrants are known; the two players can
 * only meet in the final, a PvP battle the host starts once both asked for it.
 * Plain class: the session service feeds it messages and broadcasts `state`.
 */
export class TournamentRun {
  private readonly bracket: TournamentBracket;
  /** Seats that asked to start the PvP final. */
  private readonly finalVotes = new Set<number>();

  constructor(
    private readonly tournament: Tournament,
    private readonly rng: Rng = Math.random,
  ) {
    const bracket = TournamentBracket.from(tournament.rounds, new Set(tournament.entrants.map((e) => e.id)));
    if (!bracket) throw new Error('invalid tournament bracket');
    this.bracket = bracket;
    this.resolve();
  }

  /** The tournament as it is broadcast (entrants + current bracket). */
  get state(): Tournament {
    return { ...this.tournament, rounds: this.bracket.toJSON() };
  }

  /** The open match of `seat`, or null (out, waiting for an opponent, or champion). */
  openMatch(seat: number): MatchRef | null {
    return this.bracket.openMatch(seatEntrantId(seat));
  }

  /** The open match between both players (the final), or null. */
  finalMatch(): MatchRef | null {
    const ref = this.openMatch(0);
    return ref && this.isHuman(ref.match.a) && this.isHuman(ref.match.b) ? ref : null;
  }

  isFinished(): boolean {
    return this.bracket.isFinished();
  }

  /**
   * The outcome of `seat`'s NPC match, played on that seat's device. Only that
   * seat's current open match against an NPC counts, so a stale or repeated
   * report changes nothing (false).
   */
  report(seat: number, round: number, index: number, won: boolean): boolean {
    const ref = this.openMatch(seat);
    if (!ref || ref.round !== round || ref.index !== index || this.finalMatch()) return false;
    const me = seatEntrantId(seat);
    const foe = ref.match.a === me ? ref.match.b! : ref.match.a!;
    this.bracket.record(round, index, won ? me : foe);
    this.resolve();
    return true;
  }

  /**
   * `seat` asks to start the final; true once both seats did (the host then
   * starts the battle). Only the open final counts.
   */
  voteFinal(seat: number, round: number, index: number): boolean {
    const ref = this.finalMatch();
    if (!ref || ref.round !== round || ref.index !== index) return false;
    this.finalVotes.add(seat);
    return TOURNAMENT_SEATS.every((s) => this.finalVotes.has(s));
  }

  /** The outcome of the PvP final (decided by the host's battle engine). */
  recordFinal(round: number, index: number, winnerSeat: number): boolean {
    const ref = this.finalMatch();
    if (!ref || ref.round !== round || ref.index !== index) return false;
    this.bracket.record(round, index, seatEntrantId(winnerSeat));
    this.finalVotes.clear();
    return true;
  }

  /** `seat` gives up (a lost guest): its open match counts as lost. */
  forfeit(seat: number): boolean {
    const ref = this.openMatch(seat);
    if (!ref) return false;
    const me = seatEntrantId(seat);
    this.bracket.record(ref.round, ref.index, ref.match.a === me ? ref.match.b! : ref.match.a!);
    this.finalVotes.clear();
    this.resolve();
    return true;
  }

  private isHuman(id: string | null): boolean {
    return !!id && TOURNAMENT_SEATS.some((s) => seatEntrantId(s) === id);
  }

  /**
   * Decides every NPC-only match whose entrants are known; once both players
   * are out, the rest of the bracket, so a champion is always shown.
   */
  private resolve(): void {
    const stillIn = new Set(
      TOURNAMENT_SEATS.map(seatEntrantId).filter((id) => this.bracket.knockedOutBy(id) === null),
    );
    const strength = (id: string) => this.tournament.entrants.find((e) => e.id === id)?.strength ?? 0;
    this.bracket.resolveAll(strength, this.rng, stillIn);
  }
}
