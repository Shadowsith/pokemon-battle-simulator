#!/usr/bin/env node
// Generates a detailed anime artwork for each trainer sprite via the Atlas
// Cloud image-edit API, using the pixel sprite as the reference image.
//
//   ATLASCLOUD_API_KEY=... node scripts/trainer-artwork/generate-trainer-artwork.mjs [--model=fallback|auto|seedream|nano-banana] [--all] [--limit=N] [--concurrency=N] [--force] [trainerId ...]
//   node scripts/trainer-artwork/generate-trainer-artwork.mjs --import [--remove-white]
//   node scripts/trainer-artwork/generate-trainer-artwork.mjs --refit [trainerId ...]
//
// Without ids every avatar selectable in the settings (TRAINER_AVATARS) is
// processed, with --all every sprite in public/assets/trainers/index.json;
// trainers already listed in artwork/index.json are skipped (unless --force),
// so the set can be built up over several runs (--limit caps one run). They
// are processed in order of fame (fame-ranking.mjs), most famous first.
// --model picks the image-edit model (see MODELS below):
//   fallback (default)  Seedream first, Nano Banana if Seedream fails
//   auto                Nano Banana for famous characters, Seedream for the rest
//   seedream | nano-banana  that model only
// Nano Banana cannot output transparency, so its white background is keyed
// out afterwards (removeWhiteBackground); it also draws the figure nearly
// frame-filling, so it is scaled down to the Seedream figure size (fitFigure).
//
// Output: public/assets/trainers/artwork/<id>.webp (3:4, downscaled to keep
// the app bundle small) plus artwork/index.json listing every id that has
// artwork - the app only switches to artwork for ids in that manifest.
//
// --import (no API key needed): converts PNGs placed by hand in artwork/
// (<id>.png, e.g. from manual trials) to <id>.webp the same way and rewrites
// the manifest. The PNGs are left in place for you to delete. With
// --remove-white their white background is keyed out as well.
//
// --refit (no API key needed): scales the figure of existing artwork/<id>.webp
// files to the Seedream size in place, e.g. for older Nano Banana results -
// only figures at least REFIT_MIN_HEIGHT of the image tall; without ids every
// artwork is checked.

import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { NANO_BANANA_TOP, fameRank } from './fame-ranking.mjs';
import { fitFigure, removeWhiteBackground, toWebp } from './image-processing.mjs';

const API = 'https://api.atlascloud.ai/api/v1/model';
/**
 * Supported image-edit models: the API model id, a prompt and the
 * model-specific request parameters (both generate a 3:4 image).
 */
const MODELS = {
  seedream: {
    id: 'bytedance/seedream-v5.5/edit',
    prompt:
      'Generate anime artwork based on the pixel sprite in the reference, same position as in the pixel sprite, transparent background.',
    params: { size: '1344*1792', output_format: 'png', background: 'transparent' },
  },
  'nano-banana': {
    id: 'google/nano-banana-2.1-developer/edit',
    prompt:
      'Generate anime artwork based on the pixel sprite in the reference, same position as in the pixel sprite, white background, no shadow',
    params: { aspect_ratio: '3:4', resolution: '1k', thinking_level: 'high' },
    whiteBackground: true,
    fillsFrame: true,
  },
};
/** The models a strategy tries for a sprite id, in order; the next one only runs if the previous failed. */
function modelsFor(strategy, id) {
  if (strategy === 'fallback') return ['seedream', 'nano-banana'];
  if (strategy === 'auto') return [fameRank(id) < NANO_BANANA_TOP ? 'nano-banana' : 'seedream'];
  return [strategy];
}
const STRATEGIES = ['fallback', 'auto', ...Object.keys(MODELS)];

/** Every avatar selectable in the settings, read from the app's trainer model. */
async function selectableAvatarIds() {
  const { TRAINER_AVATARS } = await import('../../src/app/core/models/trainer.model.ts');
  return TRAINER_AVATARS.map((a) => a.id);
}
const SPRITE_URL = 'https://play.pokemonshowdown.com/sprites/trainers';
const TRAINERS_DIR = join(dirname(fileURLToPath(import.meta.url)), '../../public/assets/trainers');
const OUT_DIR = join(TRAINERS_DIR, 'artwork');
const MANIFEST = join(OUT_DIR, 'index.json');
const POLL_MS = 2000;
const TIMEOUT_MS = 5 * 60 * 1000;
/** A freshly created prediction can answer 404 for a short while; keep polling that long. */
const NOT_FOUND_GRACE_MS = 30 * 1000;

/** Display name for a sprite id - mirrors the fallback of trainerLabel() in trainer.model.ts. */
function trainerName(id) {
  return id
    .split('-')[0]
    .split(/[\s_]+/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

class AtlasImageClient {
  #key;
  #model;

  constructor(key, model) {
    this.#key = key;
    this.#model = model;
  }

  async edit(referenceUrl) {
    const res = await this.#request(`${API}/generateImage`, {
      method: 'POST',
      body: JSON.stringify({
        model: this.#model.id,
        prompt: this.#model.prompt,
        reference_images: [referenceUrl],
        ...this.#model.params,
        enable_sync_mode: false,
        enable_base64_output: false,
      }),
    });
    const id = res?.data?.id;
    if (!id) throw new Error(`No prediction id in response: ${JSON.stringify(res)}`);
    return this.#poll(id);
  }

  async #poll(id) {
    const start = Date.now();
    while (Date.now() < start + TIMEOUT_MS) {
      let data;
      try {
        ({ data } = await this.#request(`${API}/prediction/${id}`));
      } catch (err) {
        if (err.status !== 404 || Date.now() > start + NOT_FOUND_GRACE_MS) throw err;
        await new Promise((r) => setTimeout(r, POLL_MS));
        continue;
      }
      if (data.status === 'completed' || data.status === 'succeeded') return data.outputs[0];
      if (data.status === 'failed') throw new Error(data.error || 'Generation failed');
      await new Promise((r) => setTimeout(r, POLL_MS));
    }
    throw new Error(`Prediction ${id} timed out`);
  }

  async #request(url, init = {}) {
    const res = await fetch(url, {
      ...init,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${this.#key}` },
    });
    const text = await res.text();
    if (!res.ok) throw Object.assign(new Error(`HTTP ${res.status} ${url}: ${text}`), { status: res.status });
    return JSON.parse(text);
  }
}

async function saveArtwork(url, file, model) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Download HTTP ${res.status}: ${url}`);
  let image = Buffer.from(await res.arrayBuffer());
  if (model.whiteBackground) image = await removeWhiteBackground(image);
  if (model.fillsFrame) image = await fitFigure(image);
  await toWebp(image, file);
}

/** --refit only shrinks figures at least this share of the image height (frame-filling Nano Banana results). */
const REFIT_MIN_HEIGHT = 0.85;

/** Scales oversized figures of existing artwork/<id>.webp files (all without ids) to the Seedream size, in place. */
async function refit(ids) {
  for (const id of ids.length ? ids : [...(await readManifest())]) {
    const file = join(OUT_DIR, `${id}.webp`);
    if (!existsSync(file)) throw new Error(`No artwork for ${id}`);
    const fitted = await fitFigure(await readFile(file), REFIT_MIN_HEIGHT);
    if (!fitted) continue;
    await toWebp(fitted, file);
    console.log(`✓ refitted ${id}`);
  }
}

/** Ids listed in artwork/index.json (empty if there is none yet). */
async function readManifest() {
  return existsSync(MANIFEST) ? new Set(JSON.parse(await readFile(MANIFEST, 'utf8'))) : new Set();
}

async function writeManifest() {
  const ids = (await readdir(OUT_DIR))
    .filter((f) => f.endsWith('.webp'))
    .map((f) => f.slice(0, -'.webp'.length))
    .sort();
  await writeFile(MANIFEST, JSON.stringify(ids) + '\n');
  return ids.length;
}

/** Converts hand-placed artwork/<id>.png files to webp (overwriting an older webp only with --force). */
async function importPngs(force, removeWhite) {
  const pngs = (await readdir(OUT_DIR)).filter((f) => f.endsWith('.png'));
  for (const f of pngs) {
    const file = join(OUT_DIR, f.replace(/\.png$/, '.webp'));
    if (!force && existsSync(file)) continue;
    const input = join(OUT_DIR, f);
    await toWebp(removeWhite ? await removeWhiteBackground(input) : input, file);
    console.log(`✓ imported ${f}`);
  }
}

function parseArgs(argv) {
  const opts = { model: 'fallback', all: false, limit: Infinity, concurrency: 3, force: false, import: false, refit: false, removeWhite: false, ids: [] };
  for (const arg of argv) {
    if (arg.startsWith('--model=')) opts.model = arg.slice(8);
    else if (arg.startsWith('--limit=')) opts.limit = Number(arg.slice(8));
    else if (arg.startsWith('--concurrency=')) opts.concurrency = Number(arg.slice(14));
    else if (arg === '--force') opts.force = true;
    else if (arg === '--import') opts.import = true;
    else if (arg === '--all') opts.all = true;
    else if (arg === '--refit') opts.refit = true;
    else if (arg === '--remove-white') opts.removeWhite = true;
    else if (arg.startsWith('--')) throw new Error(`Unknown option ${arg}`);
    else opts.ids.push(arg);
  }
  if (!STRATEGIES.includes(opts.model)) throw new Error(`Unknown model ${opts.model} (${STRATEGIES.join(', ')})`);
  return opts;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  await mkdir(OUT_DIR, { recursive: true });
  if (opts.import) {
    await importPngs(opts.force, opts.removeWhite);
    console.log(`Done. ${await writeManifest()} artworks in total.`);
    return;
  }
  if (opts.refit) {
    await refit(opts.ids);
    return;
  }
  const key = process.env.ATLASCLOUD_API_KEY;
  if (!key) throw new Error('ATLASCLOUD_API_KEY is not set');

  const all = opts.ids.length
    ? opts.ids
    : opts.all
      ? JSON.parse(await readFile(join(TRAINERS_DIR, 'index.json'), 'utf8'))
      : await selectableAvatarIds();
  const done = await readManifest();
  const todo = all
    .filter((id) => opts.force || !done.has(id))
    .sort((a, b) => fameRank(a) - fameRank(b))
    .slice(0, opts.limit);
  console.log(`${todo.length} trainer(s) to generate (${all.length - todo.length} skipped or over the limit).`);

  const clients = Object.fromEntries(Object.entries(MODELS).map(([name, model]) => [name, new AtlasImageClient(key, model)]));
  let cursor = 0;
  let failed = 0;
  const worker = async () => {
    while (cursor < todo.length) {
      const id = todo[cursor++];
      const models = modelsFor(opts.model, id);
      for (const [n, model] of models.entries()) {
        try {
          const url = await clients[model].edit(`${SPRITE_URL}/${id}.png`);
          await saveArtwork(url, join(OUT_DIR, `${id}.webp`), MODELS[model]);
          console.log(`✓ ${id} (${model})`);
          break;
        } catch (err) {
          const last = n === models.length - 1;
          if (last) failed++;
          console.log(`✗ ${id} (${model}): ${err.message}${last ? '' : ' - retrying with ' + models[n + 1]}`);
        }
      }
    }
  };
  // Always rewrite the manifest, so the images finished before a failure show up.
  try {
    await Promise.all(Array.from({ length: Math.max(1, opts.concurrency) }, worker));
  } finally {
    const total = await writeManifest();
    console.log(`Done. ${failed} failed, ${total} artworks in total.`);
  }
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
