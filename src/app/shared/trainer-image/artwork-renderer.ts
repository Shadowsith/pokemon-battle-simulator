import { Injectable } from '@angular/core';

/** Pixel rectangle inside an image. */
export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** How the image fills its box, as CSS `object-fit` (contain / cover). */
export type Fit = 'contain' | 'cover';

/** Alpha at or below this counts as empty margin (soft noise around the figure). */
const ALPHA_THRESHOLD = 8;

/**
 * Renders trainer artwork for the box it is shown in: crops the transparent
 * margin around the figure and downscales it with high-quality smoothing to
 * the box's device pixels, so a 768 × 1024 artwork stays crisp in an 80 px
 * box without shipping a small copy. Results are blob URLs, cached per
 * source, box and fit; jobs run one at a time to keep large avatar grids from
 * blocking the page.
 */
@Injectable({ providedIn: 'root' })
export class ArtworkRenderer {
  private readonly bounds = new Map<string, Promise<Rect>>();
  private readonly results = new Map<string, Promise<string>>();
  private queue: Promise<unknown> = Promise.resolve();

  /** Blob URL of `src` cropped and scaled for a `boxW` × `boxH` CSS px box. */
  render(src: string, boxW: number, boxH: number, fit: Fit): Promise<string> {
    const dpr = window.devicePixelRatio || 1;
    const w = Math.round(boxW * dpr);
    const h = Math.round(boxH * dpr);
    const key = `${src}|${w}x${h}|${fit}`;
    let result = this.results.get(key);
    if (!result) {
      result = this.enqueue(() => this.draw(src, w, h, fit));
      result.catch(() => this.results.delete(key));
      this.results.set(key, result);
    }
    return result;
  }

  /** Smallest rectangle holding every pixel with alpha above the threshold. */
  static alphaBounds(data: Uint8ClampedArray, width: number, height: number): Rect {
    let minX = width;
    let minY = height;
    let maxX = -1;
    let maxY = -1;
    for (let y = 0; y < height; y++) {
      const row = y * width * 4;
      for (let x = 0; x < width; x++) {
        if (data[row + x * 4 + 3] > ALPHA_THRESHOLD) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }
    if (maxX < 0) return { x: 0, y: 0, w: width, h: height };
    return { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 };
  }

  /**
   * Output size of a `w` × `h` figure in a `boxW` × `boxH` box: fitted whole
   * (contain) or filling it (cover), never larger than the source.
   */
  static fittedSize(w: number, h: number, boxW: number, boxH: number, fit: Fit): { w: number; h: number } {
    const scale = Math.min(1, fit === 'cover' ? Math.max(boxW / w, boxH / h) : Math.min(boxW / w, boxH / h));
    return { w: Math.max(1, Math.round(w * scale)), h: Math.max(1, Math.round(h * scale)) };
  }

  private enqueue<T>(job: () => Promise<T>): Promise<T> {
    const run = this.queue.then(job, job);
    this.queue = run.catch(() => undefined);
    return run;
  }

  private async draw(src: string, boxW: number, boxH: number, fit: Fit): Promise<string> {
    const img = await ArtworkRenderer.load(src);
    const rect = await this.figure(src, img);
    const out = ArtworkRenderer.fittedSize(rect.w, rect.h, boxW, boxH, fit);

    // Halve step by step, then one final smooth draw: a single large
    // downscale skips pixels in browsers without good 'high' smoothing.
    let source: CanvasImageSource = img;
    let sx = rect.x;
    let sy = rect.y;
    let sw = rect.w;
    let sh = rect.h;
    while (sw / 2 >= out.w && sh / 2 >= out.h) {
      const step = ArtworkRenderer.canvas(Math.round(sw / 2), Math.round(sh / 2));
      step.ctx.drawImage(source, sx, sy, sw, sh, 0, 0, step.canvas.width, step.canvas.height);
      source = step.canvas;
      sx = 0;
      sy = 0;
      sw = step.canvas.width;
      sh = step.canvas.height;
    }
    const final = ArtworkRenderer.canvas(out.w, out.h);
    final.ctx.drawImage(source, sx, sy, sw, sh, 0, 0, out.w, out.h);

    const blob = await new Promise<Blob | null>((resolve) => final.canvas.toBlob(resolve, 'image/png'));
    if (!blob) throw new Error(`artwork render failed: ${src}`);
    return URL.createObjectURL(blob);
  }

  /**
   * The figure rectangle of `src`, computed once per source. Only the
   * rectangle is kept: holding hundreds of decoded artworks would cost far
   * more memory than reloading one from the HTTP cache.
   */
  private figure(src: string, img: HTMLImageElement): Promise<Rect> {
    let entry = this.bounds.get(src);
    if (!entry) {
      const { canvas, ctx } = ArtworkRenderer.canvas(img.naturalWidth, img.naturalHeight, true);
      ctx.drawImage(img, 0, 0);
      const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
      entry = Promise.resolve(ArtworkRenderer.alphaBounds(data, canvas.width, canvas.height));
      this.bounds.set(src, entry);
    }
    return entry;
  }

  private static async load(src: string): Promise<HTMLImageElement> {
    const img = new Image();
    img.src = src;
    await img.decode();
    return img;
  }

  private static canvas(
    w: number,
    h: number,
    readBack = false
  ): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d', { willReadFrequently: readBack })!;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    return { canvas, ctx };
  }
}
