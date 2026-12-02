/**
 * Which battle music folder is used.
 * - 'original': copyrighted game rips in assets/sounds/music/original (local dev only).
 * - 'free-midi': self-composed MIDI themes in assets/sounds/music/free/midi.
 * - 'free-ai': AI-generated themes in assets/sounds/music/free/ai-generated.
 */
export type MusicSource = 'original' | 'free-midi' | 'free-ai';

export const MUSIC_SOURCES: readonly MusicSource[] = ['original', 'free-midi', 'free-ai'];

export const DEFAULT_MUSIC_SOURCE: MusicSource = 'original';

export function isMusicSource(value: unknown): value is MusicSource {
  return value === 'original' || value === 'free-midi' || value === 'free-ai';
}

/** Whether the source is one of the free replacements (as opposed to the original rips). */
export function isFreeMusicSource(source: MusicSource): boolean {
  return source !== 'original';
}
