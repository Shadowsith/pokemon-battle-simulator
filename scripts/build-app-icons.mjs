// Draws the app icon and splash (an original Hyper Ball emblem) as SVG and renders
// every platform's icon files from it:
//   assets/            sources for @capacitor/assets (icon-only / -foreground /
//                      -background 1024², splash / splash-dark 2732²); run
//                      `npx capacitor-assets generate --android` afterwards
//   electron/assets/   icon.png (1024², electron-builder derives .icns), icon.ico,
//                      splash.png
//   public/            favicon.ico, apple-touch-icon.png
// Needs `rsvg-convert` (librsvg) and ImageMagick (`magick`, for .ico) on the PATH.
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

/** Hyper Ball drawn in a unit space: centre (0,0), radius 100. */
const BALL = `
  <defs>
    <clipPath id="ball"><circle r="100"/></clipPath>
    <clipPath id="top"><path d="M-100 0 A100 100 0 0 1 100 0 Z"/></clipPath>
    <radialGradient id="topShade" cx="-0.35" cy="-0.55" r="1.3">
      <stop offset="0" stop-color="#4a4a52"/>
      <stop offset="0.55" stop-color="#1f1f24"/>
      <stop offset="1" stop-color="#0c0c0f"/>
    </radialGradient>
    <radialGradient id="bottomShade" cx="-0.3" cy="-0.2" r="1.3">
      <stop offset="0" stop-color="#ffffff"/>
      <stop offset="0.6" stop-color="#eceef2"/>
      <stop offset="1" stop-color="#b9bdc7"/>
    </radialGradient>
    <linearGradient id="gold" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#ffe56b"/>
      <stop offset="1" stop-color="#f2b705"/>
    </linearGradient>
  </defs>
  <circle r="104" cy="6" fill="#000" opacity="0.28"/>
  <g clip-path="url(#ball)">
    <rect x="-100" y="0" width="200" height="100" fill="url(#bottomShade)"/>
    <rect x="-100" y="-100" width="200" height="100" fill="url(#topShade)"/>
    <g clip-path="url(#top)" fill="none" stroke="url(#gold)" stroke-width="27" stroke-linecap="butt">
      <path d="M-50 4 C-54 -40 -46 -72 -24 -104"/>
      <path d="M50 4 C54 -40 46 -72 24 -104"/>
    </g>
    <rect x="-100" y="-10" width="200" height="20" fill="#111114"/>
  </g>
  <circle r="31" fill="#111114"/>
  <circle r="23" fill="#f4f5f8"/>
  <circle r="14" fill="#ffffff" stroke="#c9ccd4" stroke-width="3"/>
  <ellipse cx="-42" cy="-58" rx="26" ry="14" transform="rotate(-35 -42 -58)" fill="#fff" opacity="0.22"/>
  <circle r="100" fill="none" stroke="#111114" stroke-width="7"/>`;

/** Deep blue arena backdrop with a faint ring behind the ball; `radius` rounds its corners. */
const background = (size, dark, radius = 0, height = size) => `
  <defs>
    <radialGradient id="bg" cx="0.5" cy="0.42" r="0.75">
      <stop offset="0" stop-color="${dark ? '#262b52' : '#4a5bd4'}"/>
      <stop offset="1" stop-color="${dark ? '#090b1a' : '#1b2167'}"/>
    </radialGradient>
  </defs>
  <rect width="${size}" height="${height}" rx="${radius}" fill="url(#bg)"/>
  <circle cx="${size / 2}" cy="${height / 2}" r="${Math.min(size, height) * 0.36}" fill="none"
    stroke="#ffffff" stroke-opacity="0.07" stroke-width="${Math.min(size, height) * 0.02}"/>`;

/** Places the unit ball at the canvas centre; `share` is its diameter relative to the height. */
const ball = (width, share, height = width) =>
  `<g transform="translate(${width / 2} ${height / 2}) scale(${(height * share) / 200})">${BALL}</g>`;

const svg = (width, height, body) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${body}</svg>`;

/** Renders one square (or `width`×`height`) SVG body to a PNG file below the repo root. */
function render(path, body, width, height = width) {
  const out = join(ROOT, path);
  mkdirSync(dirname(out), { recursive: true });
  execFileSync('rsvg-convert', ['-w', String(width), '-h', String(height), '-o', out], {
    input: svg(width, height, body),
  });
  console.log(`wrote ${path}`);
}

/** Bundles the body rendered at each size into one multi-resolution .ico file. */
function renderIco(path, body, sizes) {
  const tmp = mkdtempSync(join(tmpdir(), 'app-icons-'));
  try {
    const pngs = sizes.map((size) => {
      const png = join(tmp, `${size}.png`);
      execFileSync('rsvg-convert', ['-w', String(size), '-h', String(size), '-o', png], {
        input: svg(1024, 1024, body),
      });
      return png;
    });
    execFileSync('magick', [...pngs, join(ROOT, path)]);
    console.log(`wrote ${path}`);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

const APP_ICON = background(1024, false) + ball(1024, 0.7);
// Desktop icons are rounded squares with a small margin, like native app icons.
const DESKTOP_ICON = `<g transform="translate(51 51) scale(0.9)">${background(1024, false, 190)}</g>${ball(1024, 0.66)}`;
// Favicons stay legible at 16 px only when the ball fills the whole tile.
const FAVICON = ball(1024, 0.94);

// Capacitor sources. Adaptive icon: capacitor-assets insets the foreground by 16.7 % (it then
// fills the visible launcher area), so the ball may take ~80 % of the foreground image.
render('assets/icon-only.png', APP_ICON, 1024);
render('assets/icon-foreground.png', ball(1024, 0.78), 1024);
render('assets/icon-background.png', background(1024, false), 1024);
render('assets/splash.png', background(2732, false) + ball(2732, 0.26), 2732);
render('assets/splash-dark.png', background(2732, true) + ball(2732, 0.26), 2732);

// Electron: packaging icons (electron-builder `buildResources`) and the boot splash, which the
// runtime shows at 400×300 (rendered at 2× for HiDPI screens).
render('electron/assets/icon.png', DESKTOP_ICON, 1024);
renderIco('electron/assets/icon.ico', DESKTOP_ICON, [16, 24, 32, 48, 64, 128, 256]);
render('electron/assets/splash.png', background(800, true, 0, 600) + ball(800, 0.5, 600), 800, 600);

// Web.
renderIco('public/favicon.ico', FAVICON, [16, 32, 48]);
render('public/apple-touch-icon.png', APP_ICON, 180);
