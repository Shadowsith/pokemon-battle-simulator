import { randomSeed } from '../battle/engine/rng';
import { MinigameDifficulty, MinigameSeatConfig, MinigameStartConfig, SEAT_COUNT } from '../minigames/minigame-types';
import { minigameById } from '../minigames/minigame-registry';
import { MinigameRng } from '../minigames/minigame-rng';

/** One human seat of the lobby, as the round builder sees it. */
export interface MgLobbySeat {
  seat: number;
  name: string;
  avatarId: string;
  /** The species this device picked in the lobby; undefined = the host assigns one. */
  species?: number;
}

/**
 * Builds a minigame round's `mgStart` payload (docs/minigames-concept.md,
 * section 7): the human seats keep their lanes (slot = seat), the remaining
 * lanes become NPCs. Species come from the lobby picks; unpicked and NPC
 * lanes are drawn without repetition from the game's pool (seeded, so a
 * rematch with the same seed would repeat the lineup).
 */
export function buildMgStart(gameId: string, difficulty: MinigameDifficulty, lobbySeats: readonly MgLobbySeat[]): MinigameStartConfig {
  const def = minigameById(gameId);
  if (!def) throw new Error('Unbekanntes Minispiel.');
  const seed = randomSeed();
  const rng = new MinigameRng(`${seed}:lineup`);
  const pool = rng.shuffle([...def.speciesPool]);
  const taken = new Set<number>(lobbySeats.map((s) => s.species).filter((s): s is number => s !== undefined));
  const nextFree = (): number => {
    const free = pool.find((p) => !taken.has(p));
    const species = free ?? pool[0];
    taken.add(species);
    return species;
  };
  const seats: MinigameSeatConfig[] = [];
  for (const s of lobbySeats) {
    seats.push({
      seat: s.seat,
      slot: s.seat,
      species: s.species ?? nextFree(),
      kind: s.seat === 0 ? 'local' : 'remote',
      name: s.name,
      avatarId: s.avatarId,
    });
  }
  // The lanes no human plays belong to NPCs.
  for (let slot = lobbySeats.length; slot < SEAT_COUNT; slot++) {
    seats.push({ seat: -1, slot, species: nextFree(), kind: 'npc', name: '', avatarId: '' });
  }
  return { game: gameId, seed, difficulty, seats };
}
