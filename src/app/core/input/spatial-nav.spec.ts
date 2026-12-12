import { NavRect, pickNext } from './spatial-nav';

function rect(left: number, top: number, w = 100, h = 40): NavRect {
  return { left, top, right: left + w, bottom: top + h };
}

describe('pickNext', () => {
  // 2x2 grid: 0 1 / 2 3
  const grid = [rect(0, 0), rect(120, 0), rect(0, 60), rect(120, 60)];

  it('moves through a 2x2 grid', () => {
    expect(pickNext(grid[0], grid, 'right')).toBe(1);
    expect(pickNext(grid[0], grid, 'down')).toBe(2);
    expect(pickNext(grid[3], grid, 'left')).toBe(2);
    expect(pickNext(grid[3], grid, 'up')).toBe(1);
  });

  it('returns -1 when nothing lies in that direction', () => {
    expect(pickNext(grid[0], grid, 'left')).toBe(-1);
    expect(pickNext(grid[0], grid, 'up')).toBe(-1);
    expect(pickNext(rect(0, 0), [], 'down')).toBe(-1);
  });

  it('prefers the aligned item in an offset row', () => {
    const from = rect(100, 0);
    const row = [rect(0, 60), rect(90, 60), rect(220, 60)];
    expect(pickNext(from, row, 'down')).toBe(1);
  });

  it('prefers a near item slightly off-axis over a far aligned one', () => {
    const from = rect(0, 0);
    expect(pickNext(from, [rect(500, 0), rect(110, 10)], 'right')).toBe(1);
  });
});
