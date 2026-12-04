#!/usr/bin/env node
/**
 * Synthesizes original, GBA-style move sounds from scratch (no samples) into
 * public/assets/sounds/moves/free/<showdownId>.mp3, and the non-move battle
 * sounds (recipes/misc.mjs, e.g. ball_open) and the minigame sounds
 * (recipes/minigames.mjs, mg_*) into public/assets/sounds/misc/free/.
 *
 * Each recipe (scripts/move-sounds/recipes/<type>.mjs) only borrows the
 * *shape* of a move (timing taken from its battle animation, rough
 * loudness/brightness curve) and builds the audio from Game Boy style voices.
 * The result is crushed to the GBA's ~13 kHz / 8-bit output via sox and
 * encoded with ffmpeg.
 *
 * Usage: node scripts/synth-move-sounds.mjs [id ...]   (default: all recipes)
 * Requires: sox, ffmpeg on PATH.
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { RECIPES } from './move-sounds/recipes/index.mjs';
import { MINIGAMES } from './move-sounds/recipes/minigames.mjs';
import { MISC } from './move-sounds/recipes/misc.mjs';

const SOUNDS = join(dirname(fileURLToPath(import.meta.url)), '../public/assets/sounds');

/** Every recipe id with its output folder. */
const JOBS = new Map([
  ...Object.entries(RECIPES).map(([id, recipe]) => [id, { recipe, dir: join(SOUNDS, 'moves/free') }]),
  ...Object.entries(MISC).map(([id, recipe]) => [id, { recipe, dir: join(SOUNDS, 'misc/free') }]),
  ...Object.entries(MINIGAMES).map(([id, recipe]) => [id, { recipe, dir: join(SOUNDS, 'misc/free') }]),
]);

function render(id) {
  const job = JOBS.get(id);
  if (!job) throw new Error(`No recipe for "${id}"`);
  const track = job.recipe();
  track.normalize();

  const tmp = mkdtempSync(join(tmpdir(), 'synth-'));
  try {
    const raw = join(tmp, 'raw.wav');
    const gba = join(tmp, 'gba.wav');
    writeFileSync(raw, track.toWav());
    // GBA output: ~13 kHz, 8-bit, then back to 44.1 kHz for playback.
    execFileSync('sox', ['-G', raw, '-b', '8', gba, 'rate', '13379', 'dither']);
    mkdirSync(job.dir, { recursive: true });
    const out = join(job.dir, `${id}.mp3`);
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', gba, '-ar', '44100', '-ac', '1', '-b:a', '128k', out]);
    console.log(`wrote ${out}`);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

const ids = process.argv.slice(2);
for (const id of ids.length ? ids : JOBS.keys()) render(id);
