# Asset compression concept

Goal: shrink what ships in the app (web build, Android, iOS) as far as possible **without an
audible or visible loss against today's assets**. Measured on 2026-12-04.

## 1. Status quo

`angular.json` copies all of `public/` into the build (`glob: **/*`), so everything below ships.

| Folder | Files | Size | Format today |
|---|---:|---:|---|
| `sounds/moves/` (original clips) | 673 | 124 MB | mp3 **320 kbit/s stereo + embedded JPEG cover art** |
| `sounds/music/original/` | 18 | 107 MB | mp3 ~245 kbit/s, 3–5 min |
| `sprites/showdown/` front + `back/` | 1442 | 84 MB (44.6 + 39.8) | animated GIF, 16-colour palettes |
| `sounds/music/free/ai-generated/` | 18 | 47 MB | mp3 256 kbit/s |
| `sounds/music/free/midi/` | 18 | 43 MB | mp3 160 kbit/s CBR |
| `sounds/moves/free/` | 621 | 18.5 MB | mp3 128 kbit/s mono |
| `trainers/artwork/` | 278 | 16.8 MB | WebP 768×1024 |
| `sounds/cries/` | 721 | 3.8 MB | mp3 VBR (`-q:a 4`) |
| `trainers/*.png` | 1500 | 1.1 MB | PNG 80×80 |
| `data/`, `backgrounds/`, `sounds/misc/` | — | 1.3 MB | JSON, SVG, mp3 |
| **Total** | | **447 MB** | |

### Findings

1. **597 of the 673 original move clips are never played.** `AudioService.moveSources()` tries
   `moves/free/<id>.mp3` first and only falls back to `moves/<id>.mp3` when that file is
   missing. The shadowed originals weigh **112 MB**; only ~12 MB of original clips are reachable.
2. **The original move clips carry cover art.** Every file embeds an mjpeg picture stream:
   **58.6 MB of the 124 MB** is pictures nobody sees. On top, 320 kbit/s stereo is far more than
   1–2 s sound effects on phone speakers need (a 9 s clip: 473 KB → 115 KB at 96 kbit/s stereo).
3. **The original music must not ship anyway** (`music/original/README.md`: copyrighted rips,
   local development only). It is 107 MB of the 447 MB.
4. **Generated audio is encoded with generous fixed bitrates**: free move sounds 128 kbit/s
   mono (`synth-move-sounds.mjs`), free music 160 kbit/s CBR (`free-music/build.py`), AI music
   256 kbit/s (`generate-ai-soundtrack.mjs`). The GBA-style material is band-limited, so it
   loses nothing at lower rates: a free move clip halves at 64 kbit/s (24.3 → 12.2 KB), a free
   theme drops 28 % at LAME VBR V5 (2.82 → 2.02 MB).
5. **Sprites are already tight.** 16-colour GIFs compress well; animated lossless WebP saved only
   ~3 % on a 40-sprite sample (one outlier −21 %). Lossy WebP smears pixel art — not an option.
6. **Trainer artwork is larger than displayed.** 768×1024 at ~60 KB each; scaled to 576×768
   at WebP q80 it halves (71 → 38 KB). AVIF brings no further gain at that size.

## 2. Principles

- **Encode once, from the best source.** Generators encode straight from their WAV/PNG
  intermediate with the final settings; never re-encode an mp3 more than once.
- **Expensive sources stay untouched.** AI artwork and AI music cost API credits: keep the
  full-quality files as masters outside `public/` and only derive the shipped versions.
- **Fix it where the asset is made.** Encoder settings live in the generator scripts; a
  normalize step only exists for assets we fetch and do not generate.
- **Stay on MP3 / GIF / WebP.** All three play everywhere (Android WebView, WKWebView,
  browsers) and the audio fallback chain stays as it is. See §5 for Opus.

## 3. Measures

### Stage A — lossless (no quality change at all)

| # | Measure | Where | Saves |
|---|---|---|---:|
| A1 | Move original move clips that have a free twin out of `public/` into a reference folder that is not shipped (e.g. `reference/sounds/moves/`), so the review/comparison workflow keeps them. `synth-move-sounds.mjs` moves the original away when it writes a new free clip. | script + one-off move | 112 MB |
| A2 | Keep `music/original/` out of release builds: a `release` configuration in `angular.json` with `"ignore": ["**/music/original/**"]` on the `public` asset glob, and `DEFAULT_MUSIC_SOURCE` = a free source for that build. Local dev keeps the rips. | `angular.json`, `music-source.model.ts` | 107 MB |
| A3 | ~~Strip cover art from every mp3~~ **Done 2026-12-04**: pictures removed from 678 files (673 original move clips, 5 original themes) with `ffmpeg -map 0:a -c copy`, tags kept, audio packets verified bit-identical. The normalize script should repeat this for newly fetched files. | normalize script | 58.7 MB (done) |
| A4 | Lossless GIF optimisation (`gifsicle -O3`, frame-diff + palette cleanup) over all sprites. Skip WebP for sprites (finding 5). | normalize script | a few % (to measure) |

### Stage B — re-encode at transparent quality

| # | Asset | Today → target | Where | Expected |
|---|---|---|---|---:|
| B1 | Free move sounds | 128k mono → **64k mono** (LAME `-b:a 64k`; optionally `-ar 22050`, the GBA voices have no content above 11 kHz) | `synth-move-sounds.mjs` line 47, then re-run all recipes | 18.5 → ~9 MB |
| B2 | Free music | 160k CBR → **VBR V5** (~130k) | `free-music/build.py` (ffmpeg call), re-render | 43 → ~31 MB |
| B3 | AI music | 256k → **VBR V4** (~165k), once, from the API file | `generate-ai-soundtrack.mjs` post-step; keep API originals as masters | 47 → ~26 MB |
| B4 | Remaining original move clips (~76) | 320k stereo → **VBR V4 joint stereo** (they are real stereo, so no mono downmix) | normalize script, once | ~12 → ~3.5 MB |
| B5 | Trainer artwork | 768×1024 → **576×768 WebP q80** (≥ 2× the largest CSS size it is shown at — check `trainer-panel` before fixing the size) | `trainer-artwork/image-processing.mjs`; masters to `reference/trainers/artwork/` | 16.8 → ~9 MB |

Cries (3.8 MB, already VBR from Showdown's ogg), trainer sprites, data, backgrounds and misc
sounds are left as they are — too small to matter.

### Expected result

| | Size |
|---|---:|
| Today | 447 MB |
| Today minus the original music (what a release must do anyway) | 340 MB |
| After stage A | ~215 MB |
| After stage B, free MIDI + AI music shipped | **~165 MB** |
| After stage B, only free MIDI music shipped | **~140 MB** |

After that, sprites are ~80 MB, i.e. over half of the app. They are needed for every species
and are already lossless-tight; further cuts there would cost visible quality.

## 4. Implementation

1. **`scripts/compress-assets.mjs`** (new, idempotent) for fetched assets: A1 one-off move,
   A3 tag stripping, A4 gifsicle, B4 re-encode. It records which files it already processed
   (e.g. a small manifest next to the assets) so B4 is never applied twice to the same file.
   It prints a before/after size report per folder.
2. **Generator changes** B1, B2, B3, B5 in their scripts, then regenerate (B1/B2 cost nothing;
   B3/B5 re-encode from the masters, no new API calls).
3. **`angular.json` release configuration** (A2) and a free default music source for it.
4. Optional: a size budget check (`du` per folder against limits) in the release script, so new
   assets that bypass the settings get noticed.

## 5. Checking the quality

- Spot-listen on a phone speaker and headphones: 10 move sounds per stage (short hits, long
  set pieces like Geomancy / Roar of Time, stereo-heavy ones), 3 themes per music source,
  including the loop point.
- Visual check of 10 artworks in the trainer panel on a high-DPI device.
- Sprites: A4 is lossless; compare frame count and timing of a few GIFs (`identify`).
- Keep the old files until the check passes (they are in git history anyway).

## 6. Options not taken (for now)

- **Opus**: about half the size of MP3 at equal quality (Geomancy at 64k: 63 KB vs. 115 KB
  MP3 96k). Ogg/Opus in WKWebView only works on recent iOS versions, and offering MP3 as
  a fallback would double the files. Worth revisiting once the minimum iOS version allows it
  and a device test passes — then it would be one more encoder switch in the same scripts.
- **AAC (m4a)**: plays everywhere, but at these bitrates hardly smaller than LAME VBR.
- **Lossy sprite compression** (`gifsicle --lossy`, lossy WebP): artefacts on pixel art.
- **Download on demand / Play Asset Delivery**: only needed if the app outgrows the store limit
  for the base download (Google Play: 200 MB compressed). At ~140–165 MB it does not.
- **Zip compression in the APK**: mp3, GIF and WebP are already compressed; Android stores
  them as they are, so the APK is about the size of the assets.
