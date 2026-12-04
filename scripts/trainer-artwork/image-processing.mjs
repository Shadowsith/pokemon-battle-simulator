// Image post-processing for generated trainer artwork: keying out a white
// background, normalizing the figure size and the final webp conversion.

import sharp from 'sharp';

/** Final artwork size (3:4, downscaled to keep the app bundle small). */
const OUT_WIDTH = 768;
const OUT_HEIGHT = 1024;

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
export async function removeWhiteBackground(input) {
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

/**
 * Figure size of a fitted artwork, as share of the image: Seedream places the
 * figure at about 70-80 % of the height, vertically centered, while Nano Banana
 * fills almost the whole frame - fitFigure() brings the latter to this size.
 */
const FIGURE_HEIGHT = 0.75;
const FIGURE_MAX_WIDTH = 0.9;
/** Pixels with at least this alpha count as part of the figure. */
const FIGURE_ALPHA = 40;

/**
 * Trims a transparent image to its figure and centers it on a transparent
 * OUT_WIDTH x OUT_HEIGHT canvas at FIGURE_HEIGHT (narrower if the figure would
 * get wider than FIGURE_MAX_WIDTH). Images without any figure are returned as
 * is. With minHeight, a figure smaller than that share of the image height is
 * left alone: null is returned.
 */
export async function fitFigure(input, minHeight = 0) {
  const { data, info } = await sharp(input).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width, height } = info;
  let left = width, top = height, right = -1, bottom = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (data[(y * width + x) * 4 + 3] < FIGURE_ALPHA) continue;
      if (x < left) left = x;
      if (x > right) right = x;
      if (y < top) top = y;
      if (y > bottom) bottom = y;
    }
  }
  if (right < 0) return sharp(input).png().toBuffer();
  if ((bottom - top + 1) / height < minHeight) return null;

  const figW = right - left + 1;
  const figH = bottom - top + 1;
  const scale = Math.min((OUT_HEIGHT * FIGURE_HEIGHT) / figH, (OUT_WIDTH * FIGURE_MAX_WIDTH) / figW);
  const w = Math.round(figW * scale);
  const h = Math.round(figH * scale);
  const figure = await sharp(data, { raw: { width, height, channels: 4 } })
    .extract({ left, top, width: figW, height: figH })
    .resize(w, h)
    .png()
    .toBuffer();
  return sharp({ create: { width: OUT_WIDTH, height: OUT_HEIGHT, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite([{ input: figure, left: Math.round((OUT_WIDTH - w) / 2), top: Math.round((OUT_HEIGHT - h) / 2) }])
    .png()
    .toBuffer();
}

export async function toWebp(input, file) {
  await sharp(input)
    .resize(OUT_WIDTH, OUT_HEIGHT, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .webp({ quality: 88, alphaQuality: 100 })
    .toFile(file);
}
