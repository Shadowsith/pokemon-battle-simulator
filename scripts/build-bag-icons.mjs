#!/usr/bin/env node
/**
 * Draws original 32 × 32 SVG icons for the consumable bag items into
 * public/assets/sprites/bag/<id>.svg (ids match BAG_ITEMS in
 * src/app/core/models/bag-item.model.ts). The Showdown item sheet has no
 * icons for these items, so they are drawn here in a simple outlined style.
 *
 * Usage: node scripts/build-bag-icons.mjs [itemId ...]   (default: all)
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const OUT_DIR = join(dirname(fileURLToPath(import.meta.url)), '../public/assets/sprites/bag');
const INK = '#2a2a33';
const STROKE = `stroke="${INK}" stroke-width="1.5" stroke-linejoin="round"`;

const svg = (body) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32" width="32" height="32">${body}</svg>\n`;

/** Lighten (+) / darken (−) a #rrggbb colour. */
function shade(hex, amount) {
  const n = parseInt(hex.slice(1), 16);
  const c = (v) => Math.max(0, Math.min(255, v + amount));
  const rgb = [c((n >> 16) & 255), c((n >> 8) & 255), c(n & 255)];
  return `#${rgb.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}

/** Small white sparkle (marks the "Top" / max variants). */
const star = (x, y, r = 3) =>
  `<path d="M${x} ${y - r}L${x + r * 0.3} ${y - r * 0.3}L${x + r} ${y}L${x + r * 0.3} ${y + r * 0.3}L${x} ${y + r}L${x - r * 0.3} ${y + r * 0.3}L${x - r} ${y}L${x - r * 0.3} ${y - r * 0.3}Z" fill="#fff" stroke="${INK}" stroke-width="0.8" stroke-linejoin="round"/>`;

/** Spray bottle (potions): nozzle head, trigger, body in `color`, white label. */
function spray(color, { label = '#fff', mark = '' } = {}) {
  return svg(
    `<rect x="12" y="3" width="8" height="5" rx="1" fill="#8a8f9c" ${STROKE}/>` +
      `<path d="M20 4.5h4v2h-4z" fill="#8a8f9c" ${STROKE}/>` +
      `<path d="M13 8h6v3h-6z" fill="#c9ccd4" ${STROKE}/>` +
      `<path d="M10 13q0-2 2-2h8q2 0 2 2v14q0 2-2 2h-8q-2 0-2-2z" fill="${color}" ${STROKE}/>` +
      `<rect x="11.5" y="16" width="9" height="7" rx="1" fill="${label}" stroke="${INK}" stroke-width="0.8"/>` +
      `<path d="M12 13v13" stroke="${shade(color, 70)}" stroke-width="1.5" stroke-linecap="round" opacity="0.8"/>` +
      mark
  );
}

/** Plus sign on a label (heal marker). */
const plus = (color) => `<path d="M16 17.2v4.6M13.7 19.5h4.6" stroke="${color}" stroke-width="1.6" stroke-linecap="round"/>`;

/** Round medicine bottle (status cures): cap + round body with liquid. */
function medicine(color, { cap = '#e8e8ee', mark = '' } = {}) {
  return svg(
    `<rect x="12" y="4" width="8" height="5" rx="1.2" fill="${cap}" ${STROKE}/>` +
      `<path d="M13 9h6v3h-6z" fill="#d6eef5" ${STROKE}/>` +
      `<circle cx="16" cy="20" r="9" fill="#d6eef5" ${STROKE}/>` +
      `<path d="M7.6 21.5a8.5 8.5 0 0 0 16.8 0z" fill="${color}"/>` +
      `<circle cx="16" cy="20" r="9" fill="none" ${STROKE}/>` +
      `<path d="M11 16q1.5-3 4-3.5" stroke="#fff" stroke-width="1.5" stroke-linecap="round" fill="none"/>` +
      mark
  );
}

/** Narrow vial (Ether family) or wide flask (Elixir family). */
function vial(color, { wide = false, mark = '' } = {}) {
  const body = wide
    ? `<path d="M13 9h6v5l6 10q1 4-3 4h-12q-4 0-3-4l6-10z" fill="#d6eef5" ${STROKE}/>` +
      `<path d="M9.2 22l-1.1 2q-1 3 2.5 3h10.8q3.5 0 2.5-3l-1.1-2z" fill="${color}"/>` +
      `<path d="M13 9h6v5l6 10q1 4-3 4h-12q-4 0-3-4l6-10z" fill="none" ${STROKE}/>`
    : `<path d="M12.5 9h7v17q0 3-3.5 3t-3.5-3z" fill="#d6eef5" ${STROKE}/>` +
      `<path d="M13.2 16h5.6v10q0 2.3-2.8 2.3t-2.8-2.3z" fill="${color}"/>` +
      `<path d="M12.5 9h7v17q0 3-3.5 3t-3.5-3z" fill="none" ${STROKE}/>`;
  return svg(
    `<rect x="12" y="4" width="8" height="5" rx="1" fill="#b07a4a" ${STROKE}/>` +
      body +
      `<path d="M14.5 11v4" stroke="#fff" stroke-width="1.3" stroke-linecap="round"/>` +
      mark
  );
}

/** Revive crystal: a yellow diamond; the max variant gets a ring and a sparkle. */
function crystal(max) {
  const gem =
    `<path d="M16 4l9 12-9 12-9-12z" fill="#f5d33f" ${STROKE}/>` +
    `<path d="M16 4l3 12-3 12-3-12z" fill="#ffe98a"/>` +
    `<path d="M7 16h18" stroke="#c99a12" stroke-width="1"/>` +
    `<path d="M16 4l9 12-9 12-9-12z" fill="none" ${STROKE}/>`;
  return svg(
    max
      ? `<circle cx="16" cy="16" r="13.5" fill="none" stroke="#f5b83f" stroke-width="2" opacity="0.9"/>` +
          gem +
          star(25, 7, 3.2)
      : gem
  );
}

/** X item: capsule bottle with a stat-coloured label and an up arrow. */
function xItem(color) {
  return svg(
    `<rect x="11" y="3" width="10" height="4" rx="1" fill="#55596a" ${STROKE}/>` +
      `<rect x="9" y="7" width="14" height="22" rx="4" fill="${color}" ${STROKE}/>` +
      `<rect x="11" y="12" width="10" height="12" rx="1.5" fill="#fff" stroke="${INK}" stroke-width="0.8"/>` +
      `<path d="M16 22v-7M13 17.5l3-3 3 3" stroke="${color}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" fill="none"/>` +
      `<path d="M10.8 9v18" stroke="${shade(color, 70)}" stroke-width="1.2" stroke-linecap="round" opacity="0.8"/>`
  );
}

/** Drink bottle (Tafelwasser, Sprudel) or can (Limonade) or milk bottle. */
function drink(kind) {
  switch (kind) {
    case 'water':
    case 'soda': {
      const glass = kind === 'water' ? '#9fd8f2' : '#7fcf8a';
      return svg(
        `<rect x="13" y="3" width="6" height="4" rx="1" fill="${kind === 'water' ? '#3a7bd5' : '#d84a4a'}" ${STROKE}/>` +
          `<path d="M13.5 7h5v4l3 3v13q0 2-2 2h-7q-2 0-2-2v-13l3-3z" fill="${glass}" ${STROKE}/>` +
          `<rect x="10.5" y="17" width="11" height="6" fill="#fff" stroke="${INK}" stroke-width="0.8"/>` +
          `<path d="M12.5 15v11" stroke="#fff" stroke-width="1.3" stroke-linecap="round" opacity="0.8"/>`
      );
    }
    case 'can':
      return svg(
        `<path d="M10 7q0-2 6-2t6 2v19q0 2-6 2t-6-2z" fill="#f2d649" ${STROKE}/>` +
          `<ellipse cx="16" cy="7" rx="6" ry="2" fill="#d5d8e0" ${STROKE}/>` +
          `<circle cx="16" cy="17" r="3.5" fill="#fff" stroke="${INK}" stroke-width="0.8"/>` +
          `<circle cx="16" cy="17" r="1.6" fill="#8bc34a"/>` +
          `<path d="M11.8 10v14" stroke="#fff6b0" stroke-width="1.3" stroke-linecap="round"/>`
      );
    default: // milk
      return svg(
        `<rect x="12.5" y="3" width="7" height="3" rx="1" fill="#3a7bd5" ${STROKE}/>` +
          `<path d="M13 6h6v4l3 4v13q0 2-2 2h-8q-2 0-2-2v-13l3-4z" fill="#fbfbfb" ${STROKE}/>` +
          `<path d="M10 18h12v5h-12z" fill="#3a7bd5"/>` +
          `<path d="M13 6h6v4l3 4v13q0 2-2 2h-8q-2 0-2-2v-13l3-4z" fill="none" ${STROKE}/>` +
          `<circle cx="18.5" cy="25.5" r="1.3" fill="${INK}"/><circle cx="13.5" cy="14.5" r="1" fill="${INK}"/>`
      );
  }
}

const ICONS = {
  potion: () => spray('#9b59d0', { mark: plus('#9b59d0') }),
  superpotion: () => spray('#f08a24', { mark: plus('#f08a24') }),
  hyperpotion: () => spray('#e8508f', { mark: plus('#e8508f') }),
  maxpotion: () => spray('#3a7bd5', { mark: plus('#3a7bd5') + star(25, 12) }),
  fullrestore: () => spray('#f2c230', { label: '#5fb85a', mark: plus('#fff') + star(25, 12) }),
  freshwater: () => drink('water'),
  sodapop: () => drink('soda'),
  lemonade: () => drink('can'),
  moomoomilk: () => drink('milk'),
  antidote: () => medicine('#5fb85a'),
  burnheal: () => medicine('#e5533d'),
  iceheal: () => medicine('#5ccbe6'),
  awakening: () => medicine('#3a6fd5'),
  paralyzeheal: () => medicine('#f2d040'),
  fullheal: () => medicine('#f2c230', { cap: '#f2c230', mark: star(23, 12) }),
  revive: () => crystal(false),
  maxrevive: () => crystal(true),
  ether: () => vial('#4aa3e8'),
  maxether: () => vial('#8a5ad6', { mark: star(23, 11) }),
  elixir: () => vial('#e8508f', { wide: true }),
  maxelixir: () => vial('#f2a830', { wide: true, mark: star(24, 8) }),
  xattack: () => xItem('#e0483a'),
  xdefense: () => xItem('#3a7bd5'),
  xspatk: () => xItem('#9b59d0'),
  xspdef: () => xItem('#3fae5a'),
  xspeed: () => xItem('#1fb8c7'),
  xaccuracy: () => xItem('#e8508f'),
};

const ids = process.argv.slice(2);
for (const id of ids) if (!ICONS[id]) throw new Error(`Unknown bag item "${id}"`);

mkdirSync(OUT_DIR, { recursive: true });
for (const id of ids.length ? ids : Object.keys(ICONS)) {
  const file = join(OUT_DIR, `${id}.svg`);
  writeFileSync(file, ICONS[id]());
  console.log(`wrote ${file}`);
}
