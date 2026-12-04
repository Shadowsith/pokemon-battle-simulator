import { MinigameResult, MinigameSeat } from './minigame-types';

/** Ranks seats by score, highest first; equal scores share a place (1, 1, 3, 4). */
export function rankSeats(seats: readonly MinigameSeat[], scores: readonly number[]): MinigameResult[] {
  const rows = seats.map((s) => ({ slot: s.slot, species: s.species, score: scores[s.slot] ?? 0, place: 0 }));
  rows.sort((a, b) => b.score - a.score || a.slot - b.slot);
  rows.forEach((row, i) => {
    row.place = i > 0 && rows[i - 1].score === row.score ? rows[i - 1].place : i + 1;
  });
  return rows;
}
