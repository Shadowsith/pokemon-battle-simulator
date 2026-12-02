#!/usr/bin/env python3
"""Compose the free (self-made) battle themes and render them with gba-synth.

Usage:  python3 scripts/free-music/build.py [theme_id ...] [--json-only]

Writes public/assets/sounds/music/free/midi/<id>.json and <id>.mp3. Every melody is newly
composed; each recipe only follows its template track in tempo, key, mood, form and
length. Rendering needs the gba-synth repo (env GBA_SYNTH, default ../gba-synth next to
this project) and ffmpeg; the mp3 is loudness-normalized to about -14 LUFS.
"""
import json
import os
import subprocess
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from recipes import THEMES  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / 'public/assets/sounds/music/free/midi'
SYNTH = Path(os.environ.get('GBA_SYNTH', ROOT.parent / 'gba-synth'))


def render(song_json, mp3):
    python = SYNTH / '.venv/bin/python'
    with tempfile.TemporaryDirectory() as tmp:
        wav = Path(tmp) / 'song.wav'
        subprocess.run([str(python if python.exists() else sys.executable), str(SYNTH / 'main.py'),
                        str(song_json), '-o', str(wav)], check=True, stdout=subprocess.DEVNULL)
        subprocess.run(['ffmpeg', '-loglevel', 'error', '-y', '-i', str(wav),
                        '-af', 'loudnorm=I=-14:TP=-1.5:LRA=11', '-ar', '44100',
                        '-b:a', '160k', str(mp3)], check=True)


def main():
    args = [a for a in sys.argv[1:] if not a.startswith('--')]
    unknown = [a for a in args if a not in THEMES]
    if unknown:
        sys.exit(f'unknown theme(s): {", ".join(unknown)}; known: {", ".join(THEMES)}')
    OUT.mkdir(parents=True, exist_ok=True)
    for theme_id in args or THEMES:
        song = THEMES[theme_id]()
        path = OUT / f'{theme_id}.json'
        path.write_text(json.dumps(song.to_json(), indent=1, ensure_ascii=False) + '\n')
        bars = sum(s.steps for s in song.sections) // 16
        print(f'{theme_id}: {bars} bars, {song.seconds:.1f} s')
        if '--json-only' not in sys.argv:
            render(path, OUT / f'{theme_id}.mp3')


if __name__ == '__main__':
    main()
