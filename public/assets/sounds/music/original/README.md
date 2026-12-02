# Original battle music — remove before public release

The 18 mp3 files in this folder (`battle_gen<N>`, `arena_gen<N>`, `elite4_gen<N>`) are
**rips of the official game soundtracks**. They are copyrighted and only here for local
development and as a reference for the free replacements.

**They must be deleted before any public release** (app store build, public repository,
web deployment, shared APK).

Before removing them, point `MUSIC_DIR` in `src/app/core/services/audio.service.ts` at a
free replacement with the same file names, e.g.:

- `assets/sounds/music/free/midi/` – self-composed themes (`scripts/free-music/build.py`)
- `assets/sounds/music/free/ai-generated/` – AI versions (`scripts/generate-ai-soundtrack.mjs`;
  file names carry an `_ai_<model>` suffix, so they need renaming or a path change in code)

See also `docs/music-themes-checklist.md`.
