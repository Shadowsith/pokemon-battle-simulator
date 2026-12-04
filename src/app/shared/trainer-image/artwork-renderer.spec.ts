import { ArtworkRenderer } from './artwork-renderer';

describe('ArtworkRenderer', () => {
  function rgba(width: number, height: number, opaque: [number, number][]): Uint8ClampedArray {
    const data = new Uint8ClampedArray(width * height * 4);
    for (const [x, y] of opaque) data[(y * width + x) * 4 + 3] = 255;
    return data;
  }

  it('finds the figure inside a transparent margin', () => {
    const data = rgba(10, 8, [
      [3, 2],
      [6, 5]
    ]);
    expect(ArtworkRenderer.alphaBounds(data, 10, 8)).toEqual({ x: 3, y: 2, w: 4, h: 4 });
  });

  it('ignores faint alpha noise and keeps an empty image whole', () => {
    const data = new Uint8ClampedArray(4 * 4 * 4);
    data[3] = 5;
    expect(ArtworkRenderer.alphaBounds(data, 4, 4)).toEqual({ x: 0, y: 0, w: 4, h: 4 });
  });

  it('fits the figure whole (contain) or filling the box (cover)', () => {
    expect(ArtworkRenderer.fittedSize(500, 800, 120, 160, 'contain')).toEqual({ w: 100, h: 160 });
    expect(ArtworkRenderer.fittedSize(500, 800, 56, 56, 'cover')).toEqual({ w: 56, h: 90 });
  });

  it('never upscales beyond the source', () => {
    expect(ArtworkRenderer.fittedSize(100, 120, 400, 400, 'contain')).toEqual({ w: 100, h: 120 });
  });
});
