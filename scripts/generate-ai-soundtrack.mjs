#!/usr/bin/env node
// Generates an AI-composed version of a battle theme via the Atlas Cloud
// music API, for comparison with the rendered free themes.
//
//   ATLASCLOUD_API_KEY=... node scripts/generate-ai-soundtrack.mjs [--model=minimax|lyria|suno|suno-strict] [themeId ...]
//
// Writes public/assets/sounds/music/free/ai-generated/<themeId><suffix>.mp3 (suffix per model;
// models returning several takes add _2, _3, ...). Each prompt only
// describes style, tempo, key, form and instrumentation (derived from an
// analysis of the original track) — it never names the source game or melody.

import { writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SUNO_STYLES } from './ai-soundtrack/suno-styles.mjs';

const API = 'https://api.atlascloud.ai/api/v1/model';

// Per supported model: output file suffix, the theme table it reads its
// description from, and the request body for a theme id.
const MODELS = {
  minimax: {
    suffix: '_ai',
    themes: () => PROMPTS,
    body: (id) => ({
      model: 'minimax/music-3.0',
      prompt: PROMPTS[id],
      lyrics: '',
      is_instrumental: true,
      lyrics_optimizer: false,
      format: 'mp3',
      sample_rate: 44100,
      bitrate: 256000,
      enable_sync_mode: false,
      enable_base64_output: false,
    }),
  },
  lyria: {
    suffix: '_ai_lyria',
    themes: () => PROMPTS,
    body: (id) => ({
      model: 'google/lyria-3.5/text-to-music',
      prompt: PROMPTS[id],
      reference_images: [],
      output_format: 'mp3',
      seed: -1,
    }),
  },
  suno: {
    suffix: '_ai_suno',
    // Custom mode: the description goes into the style field, prompt (lyrics)
    // stays empty because the track is instrumental.
    themes: () => SUNO_STYLES,
    body: (id) => ({
      model: 'suno/chirp-v6',
      custom: true,
      instrumental: true,
      prompt: '',
      title: id,
      style: SUNO_STYLES[id].style,
      negative_tags: 'vocals, choir, singing, EDM drop, dubstep, electric guitar, cinematic reverb, slow intro, fade-in',
      auto_lyrics: false,
      style_weight: 0.85,
      weirdness_constraint: 0.25,
      variety: 'normal',
      duration: SUNO_STYLES[id].duration,
    }),
  },
};
// Suno pinned as closely as possible to the style description.
MODELS['suno-strict'] = {
  suffix: '_ai_suno_strict',
  themes: MODELS.suno.themes,
  body: (id) => ({ ...MODELS.suno.body(id), style_weight: 1, variety: 'off' }),
};
const OUT_DIR = join(dirname(fileURLToPath(import.meta.url)), '../public/assets/sounds/music/free/ai-generated');
const POLL_MS = 3000;
const TIMEOUT_MS = 10 * 60 * 1000;

// Analysis of the original (battle_gen1.mp3): ~171 BPM, A minor with D minor /
// Bb (Phrygian) colour, constant high energy, 16-bit handheld sampled sound,
// ~3:13 = two loops of ~1:40 plus fade.
const PROMPTS = {
  battle_gen1:
    'Instrumental 16-bit handheld RPG trainer battle theme, early-2000s portable console sound chip with sampled instruments. ' +
    'Tempo 171 BPM, 4/4, key of A minor with chromatic and Phrygian colour (B-flat, D minor and E major chords; progressions like Am–Am–F–G and Am–F–E, Dm–E–Am). ' +
    'Form: starts immediately with a fast descending chromatic sixteenth-note run over a pounding A pedal and syncopated band hits; ' +
    'then a driving main theme with a short catchy heroic lead melody and offbeat chord stabs; ' +
    'a contrasting lifting B section with rapid sixteenth-note arpeggios; ' +
    'a relentless ostinato riff section; a tense bridge with long held notes over a snare roll; ' +
    'the main theme returns harmonised in parallel thirds; a galloping riff; a climbing turnaround that loops seamlessly back to the start. ' +
    'Instrumentation: bright synth brass lead doubled by a square-wave pulse lead, string-ensemble stabs, ' +
    'fast octave-jumping synth bass, tight punchy drum kit with snappy snare and driving eighth-note hi-hats, ' +
    'crash cymbals on every section start, tom fills and timpani accents into transitions, orchestra-hit punctuation. ' +
    'Mood: urgent, determined, adventurous, confident, constant high energy from the first second, no fade-in, no breakdown, no slow part. ' +
    'Production: lo-fi 32 kHz sampler character, dry and punchy, narrow stereo, little reverb, retro video game music. ' +
    'No vocals, no choir, no singing, no modern EDM drop, no cinematic orchestral reverb, no guitars.',
};

class AtlasMusicClient {
  #key;

  constructor(key) {
    this.#key = key;
  }

  async generate(body) {
    const res = await this.#request(`${API}/generateAudio`, {
      method: 'POST',
      body: JSON.stringify(body),
    });
    const id = res?.data?.id;
    if (!id) throw new Error(`No prediction id in response: ${JSON.stringify(res)}`);
    return this.#poll(id);
  }

  async #poll(id) {
    const deadline = Date.now() + TIMEOUT_MS;
    while (Date.now() < deadline) {
      const { data } = await this.#request(`${API}/prediction/${id}`);
      if (data.status === 'completed' || data.status === 'succeeded') return data.outputs;
      if (data.status === 'failed') throw new Error(data.error || 'Generation failed');
      process.stdout.write('.');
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

async function download(url, file) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Download failed: HTTP ${res.status}`);
  await writeFile(file, Buffer.from(await res.arrayBuffer()));
}

async function main() {
  const key = process.env.ATLASCLOUD_API_KEY;
  if (!key) {
    console.error('Set ATLASCLOUD_API_KEY.');
    process.exit(1);
  }
  const args = process.argv.slice(2);
  const modelName = args.find((a) => a.startsWith('--model='))?.slice(8) ?? 'minimax';
  const model = MODELS[modelName];
  if (!model) {
    console.error(`Unknown model ${modelName}. Known: ${Object.keys(MODELS).join(', ')}`);
    process.exit(1);
  }
  const ids = args.filter((a) => !a.startsWith('--'));
  const known = model.themes();
  const themes = ids.length ? ids : Object.keys(known);
  const unknown = themes.filter((id) => !known[id]);
  if (unknown.length) {
    console.error(`No ${modelName} prompt for: ${unknown.join(', ')}. Known: ${Object.keys(known).join(', ')}`);
    process.exit(1);
  }

  const client = new AtlasMusicClient(key);
  for (const id of themes) {
    process.stdout.write(`${id} (${modelName}): generating`);
    const urls = await client.generate(model.body(id));
    console.log();
    for (const [i, url] of urls.entries()) {
      const file = join(OUT_DIR, `${id}${model.suffix}${i ? `_${i + 1}` : ''}.mp3`);
      await download(url, file);
      console.log(`${id}: wrote ${file}`);
    }
  }
}

main().catch((err) => {
  console.error(`\n${err.message}`);
  process.exit(1);
});
