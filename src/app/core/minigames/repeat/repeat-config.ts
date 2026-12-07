import { MinigameDifficulty } from '../minigame-types';

/** All tunables of "Nachmacher" in one place (docs/minigames-concept.md, 1.4 A). */
export const REPEAT = {
  durationMs: 45_000,
  /** The four direction buttons, in symbol order (symbol index = button index). */
  buttons: ['up', 'right', 'down', 'left'] as const,
  button: 'up',
  /** Sequence length at the start and its maximum (then it slides by one). */
  startLen: 3,
  maxLen: 10,
  /** One symbol flashes this long during the show phase; this pause comes first. */
  symbolMs: 600,
  showLeadMs: 500,
  /** Input window: base plus a bit per symbol. */
  inputBaseMs: 3200,
  inputPerSymbolMs: 380,
  /** +1 per correct symbol, bonus for completing the whole sequence. */
  scoreSymbol: 1,
  scoreComplete: 2,
  /** Taps closer together than this are not counted. */
  minTapIntervalMs: 40,
  /** Fairy Pokémon that love to copy: Clefairy, Clefable, Jigglypuff, Togepi. */
  speciesPool: [35, 36, 39, 175],
} as const;

/**
 * NPC behaviour per difficulty: delay before the first tap, gap between taps,
 * chance per symbol to tap a wrong direction and to skip it (a skip ends in a
 * mistake at the end of the input window).
 */
export const REPEAT_NPC: Record<
  MinigameDifficulty,
  { leadMs: [number, number]; gapMs: [number, number]; errChance: number; skipChance: number }
> = {
  easy: { leadMs: [700, 1100], gapMs: [420, 560], errChance: 0.22, skipChance: 0.12 },
  normal: { leadMs: [450, 750], gapMs: [330, 450], errChance: 0.1, skipChance: 0.05 },
  hard: { leadMs: [250, 450], gapMs: [260, 340], errChance: 0.03, skipChance: 0.01 },
};
