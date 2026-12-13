import { formatElapsed } from './elapsed';

describe('formatElapsed', () => {
  it('formats m:ss from a start timestamp', () => {
    const since = 1_000_000;
    expect(formatElapsed(since, since + 42_000)).toBe('0:42');
    expect(formatElapsed(since, since + 60_000)).toBe('1:00');
    expect(formatElapsed(since, since + 119_000)).toBe('1:59');
  });

  it('never goes negative and caps at 99:59', () => {
    expect(formatElapsed(5_000, 1_000)).toBe('0:00');
    expect(formatElapsed(0, 100 * 60 * 1000)).toBe('99:00');
  });
});
