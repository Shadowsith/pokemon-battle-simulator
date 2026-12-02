#!/usr/bin/env node
// Generates a detailed anime artwork for each trainer sprite via the Atlas
// Cloud image-edit API, using the pixel sprite as the reference image.
//
//   ATLASCLOUD_API_KEY=... node scripts/generate-trainer-artwork.mjs [--limit=N] [--concurrency=N] [--force] [trainerId ...]
//   node scripts/generate-trainer-artwork.mjs --import
//
// Without ids every sprite listed in public/assets/trainers/index.json is
// processed; trainers that already have artwork are skipped (unless --force),
// so the set can be built up over several runs (--limit caps one run).
//
// Output: public/assets/trainers/artwork/<id>.webp (3:4, downscaled to keep
// the app bundle small) plus artwork/index.json listing every id that has
// artwork - the app only switches to artwork for ids in that manifest.
//
// --import (no API key needed): converts PNGs placed by hand in artwork/
// (<id>.png, e.g. from manual trials) to <id>.webp the same way and rewrites
// the manifest. The PNGs are left in place for you to delete.

import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const API = 'https://api.atlascloud.ai/api/v1/model';
const MODEL = 'bytedance/seedream-v5.5/edit';
const GEN_SIZE = '1344*1792'; // 3:4
const OUT_WIDTH = 768;
const OUT_HEIGHT = 1024;
const SPRITE_URL = 'https://play.pokemonshowdown.com/sprites/trainers';
const TRAINERS_DIR = join(dirname(fileURLToPath(import.meta.url)), '../public/assets/trainers');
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

  constructor(key) {
    this.#key = key;
  }

  async edit(prompt, referenceUrl) {
    const res = await this.#request(`${API}/generateImage`, {
      method: 'POST',
      body: JSON.stringify({
        model: MODEL,
        prompt,
        reference_images: [referenceUrl],
        size: GEN_SIZE,
        output_format: 'png',
        background: 'transparent',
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

async function saveArtwork(url, file) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Download HTTP ${res.status}: ${url}`);
  await toWebp(Buffer.from(await res.arrayBuffer()), file);
}

async function toWebp(input, file) {
  await sharp(input)
    .resize(OUT_WIDTH, OUT_HEIGHT, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .webp({ quality: 88, alphaQuality: 100 })
    .toFile(file);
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
async function importPngs(force) {
  const pngs = (await readdir(OUT_DIR)).filter((f) => f.endsWith('.png'));
  for (const f of pngs) {
    const file = join(OUT_DIR, f.replace(/\.png$/, '.webp'));
    if (!force && existsSync(file)) continue;
    await toWebp(join(OUT_DIR, f), file);
    console.log(`✓ imported ${f}`);
  }
}

function parseArgs(argv) {
  const opts = { limit: Infinity, concurrency: 3, force: false, import: false, ids: [] };
  for (const arg of argv) {
    if (arg.startsWith('--limit=')) opts.limit = Number(arg.slice(8));
    else if (arg.startsWith('--concurrency=')) opts.concurrency = Number(arg.slice(14));
    else if (arg === '--force') opts.force = true;
    else if (arg === '--import') opts.import = true;
    else if (arg.startsWith('--')) throw new Error(`Unknown option ${arg}`);
    else opts.ids.push(arg);
  }
  return opts;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  await mkdir(OUT_DIR, { recursive: true });
  if (opts.import) {
    await importPngs(opts.force);
    console.log(`Done. ${await writeManifest()} artworks in total.`);
    return;
  }
  const key = process.env.ATLASCLOUD_API_KEY;
  if (!key) throw new Error('ATLASCLOUD_API_KEY is not set');

  const all = opts.ids.length ? opts.ids : JSON.parse(await readFile(join(TRAINERS_DIR, 'index.json'), 'utf8'));
  const todo = all
    .filter((id) => opts.force || !existsSync(join(OUT_DIR, `${id}.webp`)))
    .slice(0, opts.limit);
  console.log(`${todo.length} trainer(s) to generate (${all.length - todo.length} skipped or over the limit).`);

  const client = new AtlasImageClient(key);
  let cursor = 0;
  let failed = 0;
  const worker = async () => {
    while (cursor < todo.length) {
      const id = todo[cursor++];
      const prompt = `Detailed Anime Version of Pokémon Trainer ${trainerName(id)}. See pixel sprite as reference image 1`;
      try {
        const url = await client.edit(prompt, `${SPRITE_URL}/${id}.png`);
        await saveArtwork(url, join(OUT_DIR, `${id}.webp`));
        console.log(`✓ ${id}`);
      } catch (err) {
        failed++;
        console.log(`✗ ${id}: ${err.message}`);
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
