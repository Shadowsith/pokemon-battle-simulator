#!/usr/bin/env node
// Generates a detailed anime artwork for each trainer sprite via the Atlas
// Cloud image-edit API, using the pixel sprite as the reference image.
//
//   ATLASCLOUD_API_KEY=... node scripts/trainer-artwork/generate-trainer-artwork.mjs [--model=fallback|auto|seedream|nano-banana] [--all] [--limit=N] [--concurrency=N] [--force] [trainerId ...]
//   node scripts/trainer-artwork/generate-trainer-artwork.mjs --import [--remove-white]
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
// out afterwards (removeWhiteBackground).
//
// Output: public/assets/trainers/artwork/<id>.webp (3:4, downscaled to keep
// the app bundle small) plus artwork/index.json listing every id that has
// artwork - the app only switches to artwork for ids in that manifest.
//
// --import (no API key needed): converts PNGs placed by hand in artwork/
// (<id>.png, e.g. from manual trials) to <id>.webp the same way and rewrites
// the manifest. The PNGs are left in place for you to delete. With
// --remove-white their white background is keyed out as well.

import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { NANO_BANANA_TOP, fameRank } from './fame-ranking.mjs';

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
const OUT_WIDTH = 768;
const OUT_HEIGHT = 1024;
const SPRITE_URL = 'https://play.pokemonshowdown.com/sprites/trainers';
const TRAINERS_DIR = join(dirname(fileURLToPath(import.meta.url)), '../../public/assets/trainers');
const OUT_DIR = join(TRAINERS_DIR, 'artwork');
const MANIFEST = join(OUT_DIR, 'index.json');
const POLL_MS = 2000;
const TIMEOUT_MS = 5 * 60 * 1000;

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
    const deadline = Date.now() + TIMEOUT_MS;
    while (Date.now() < deadline) {
      const { data } = await this.#request(`${API}/prediction/${id}`);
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
    if (!res.ok) throw new Error(`HTTP ${res.status} ${url}: ${text}`);
    return JSON.parse(text);
  }
}

/** A pixel counts as background white when all channels are at least this bright... */
const WHITE_MIN = 236;
/** ...and it is (nearly) unsaturated. */
const WHITE_MAX_SPREAD = 14;
/** Edge pixels brighter than this get partial alpha (anti-aliased outline). */
const EDGE_MIN = 170;
/**
 * A white area enclosed by the figure (gap between arm and body or between the
 * legs) is background too if it is at least this share of the image and its
 * mean brightness is within GAP_MAX_DARKER of the border background. White
 * clothing and eyes are smaller or slightly shaded, so they stay.
 */
const GAP_MIN_AREA = 0.0008;
const GAP_MAX_DARKER = 2.5;

/**
 * Makes the white background of an image transparent: every near-white area
 * touching the image border, plus enclosed areas that look like the same flat
 * background (see GAP_*), so white inside the figure (eyes, clothes) stays
 * opaque. The outline pixels next to the removed area get partial alpha with
 * the white blended out, to avoid a white fringe.
 */
async function removeWhiteBackground(input) {
  const { data, info } = await sharp(input).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width, height } = info;
  const size = width * height;
  const brightness = (i) => Math.min(data[i * 4], data[i * 4 + 1], data[i * 4 + 2]);
  const isWhite = (i) => {
    const r = data[i * 4], g = data[i * 4 + 1], b = data[i * 4 + 2];
    const opaque = data[i * 4 + 3] === 255;
    return opaque && Math.min(r, g, b) >= WHITE_MIN && Math.max(r, g, b) - Math.min(r, g, b) <= WHITE_MAX_SPREAD;
  };

  // Label the connected near-white areas.
  const label = new Int32Array(size).fill(-1);
  const areas = [];
  for (let start = 0; start < size; start++) {
    if (label[start] >= 0 || !isWhite(start)) continue;
    const area = { pixels: [], sum: 0, border: false };
    label[start] = areas.length;
    const stack = [start];
    while (stack.length) {
      const i = stack.pop();
      const x = i % width;
      area.pixels.push(i);
      area.sum += brightness(i);
      if (x === 0 || x === width - 1 || i < width || i >= size - width) area.border = true;
      for (const j of [x > 0 ? i - 1 : -1, x < width - 1 ? i + 1 : -1, i - width, i + width]) {
        if (j >= 0 && j < size && label[j] < 0 && isWhite(j)) {
          label[j] = label[start];
          stack.push(j);
        }
      }
    }
    areas.push(area);
  }

  const border = areas.filter((a) => a.border);
  if (!border.length) return sharp(input).png().toBuffer(); // no white background (e.g. already transparent)
  const borderPixels = border.reduce((n, a) => n + a.pixels.length, 0);
  const background = border.reduce((n, a) => n + a.sum, 0) / borderPixels;
  const removed = new Uint8Array(size);
  for (const a of areas) {
    const gap = a.pixels.length >= size * GAP_MIN_AREA && a.sum / a.pixels.length >= background - GAP_MAX_DARKER;
    if (a.border || gap) for (const i of a.pixels) removed[i] = 1;
  }

  const touchesRemoved = (i) => {
    const x = i % width;
    return (
      (x > 0 && removed[i - 1]) ||
      (x < width - 1 && removed[i + 1]) ||
      (i >= width && removed[i - width]) ||
      (i < width * (height - 1) && removed[i + width])
    );
  };
  for (let i = 0; i < width * height; i++) {
    const o = i * 4;
    if (removed[i]) {
      data[o + 3] = 0;
      continue;
    }
    if (!touchesRemoved(i)) continue;
    const min = Math.min(data[o], data[o + 1], data[o + 2]);
    if (min <= EDGE_MIN) continue;
    // Treat the pixel as the figure colour blended over white: alpha from how
    // far it is from white, colour un-blended accordingly.
    const alpha = Math.max(0.05, (255 - min) / (255 - EDGE_MIN));
    for (let c = 0; c < 3; c++) {
      data[o + c] = Math.max(0, Math.min(255, Math.round((data[o + c] - 255 * (1 - alpha)) / alpha)));
    }
    data[o + 3] = Math.round(data[o + 3] * alpha);
  }
  return sharp(data, { raw: { width, height, channels: 4 } }).png().toBuffer();
}

async function saveArtwork(url, file, whiteBackground) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Download HTTP ${res.status}: ${url}`);
  let image = Buffer.from(await res.arrayBuffer());
  if (whiteBackground) image = await removeWhiteBackground(image);
  await toWebp(image, file);
}

async function toWebp(input, file) {
  await sharp(input)
    .resize(OUT_WIDTH, OUT_HEIGHT, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .webp({ quality: 88, alphaQuality: 100 })
    .toFile(file);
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
  const opts = { model: 'fallback', all: false, limit: Infinity, concurrency: 3, force: false, import: false, removeWhite: false, ids: [] };
  for (const arg of argv) {
    if (arg.startsWith('--model=')) opts.model = arg.slice(8);
    else if (arg.startsWith('--limit=')) opts.limit = Number(arg.slice(8));
    else if (arg.startsWith('--concurrency=')) opts.concurrency = Number(arg.slice(14));
    else if (arg === '--force') opts.force = true;
    else if (arg === '--import') opts.import = true;
    else if (arg === '--all') opts.all = true;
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
          await saveArtwork(url, join(OUT_DIR, `${id}.webp`), MODELS[model].whiteBackground);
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
