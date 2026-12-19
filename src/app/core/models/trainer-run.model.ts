/**
 * Shapes shared by the run-based challenge modes (Top-Vier, Arenaleiter): a
 * region holds an ordered list of authored trainers, each with a fixed team.
 * Every Pokémon battles at level 100 in this simulator, so only species and
 * movesets are honoured, not the original levels.
 */

/** One opponent Pokémon; same shape as TeamPokemon. */
export interface RunMon {
  speciesNum: number;
  speciesId: string;
  name: string;
  /** Capitalised type names ("Water"). */
  types: string[];
  /** @pkmn/sim move ids; resolved against MOVE_LIBRARY. */
  moves: string[];
  /** Held item id (item.model.ts). */
  item?: string | null;
  /**
   * Ability id (ability.model.ts); missing = one of the species' available
   * ability slots is rolled with the battle rng when the fight starts.
   */
  ability?: import('./ability.model').AbilityId;
  /** Nature id (nature.model.ts); missing = the neutral default. */
  nature?: import('./nature.model').NatureId;
}

/** One trainer of a run, fought in list order. */
export interface RunMember {
  /** Trainer sprite id (assets/trainers/<id>.png). */
  trainerId: string;
  name: string;
  title: string;
  team: RunMon[];
  /**
   * Phase B (B4): an authored bag of consumables (item id → count) the
   * trainer starts the fight with, like a gym leader's Hypertränke.
   */
  bag?: Record<string, number>;
}

/** A gym leader: a run member who hands out a badge. */
export interface GymLeader extends RunMember {
  /** German badge name ("Felsorden"). */
  badge: string;
  /** The leader's speciality type ("Rock"); colours the badge chip. */
  type: string;
  /**
   * Shares the badge with the next member (Ben → Svenja): fought as a gym leader,
   * but the badge is only counted and shown on the partner.
   */
  sharedBadge?: boolean;
}

export interface RunRegion<M extends RunMember = RunMember> {
  id: string;
  gen: number;
  label: string;
  /** false → shown in the picker but not playable yet. */
  available: boolean;
  members: M[];
  /**
   * Optional extra final fight: the region's champion. One of these is fought
   * after the members when the player opts in (several = one is rolled per run).
   */
  champions?: M[];
}
