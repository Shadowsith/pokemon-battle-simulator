import { GamepadMapper, PadSnapshot, REPEAT_DELAY_MS, REPEAT_INTERVAL_MS } from './gamepad-mapper';

function pad(pressed: number[] = [], axes: number[] = [0, 0]): PadSnapshot {
  const buttons = Array.from({ length: 17 }, (_, i) => ({ pressed: pressed.includes(i) }));
  return { buttons, axes };
}

describe('GamepadMapper', () => {
  let mapper: GamepadMapper;
  beforeEach(() => (mapper = new GamepadMapper()));

  it('emits press on the down edge and release on the up edge only', () => {
    expect(mapper.update(pad([0]), 0)).toEqual([{ action: 'confirm', kind: 'press', source: 'pad' }]);
    expect(mapper.update(pad([0]), 16)).toEqual([]);
    expect(mapper.update(pad(), 32)).toEqual([{ action: 'confirm', kind: 'release', source: 'pad' }]);
    expect(mapper.update(pad(), 48)).toEqual([]);
  });

  it('maps the standard buttons', () => {
    const events: string[] = mapper.update(pad([1, 4, 5, 9, 12, 13, 14, 15]), 0).map((e) => e.action);
    expect(events.sort()).toEqual(['back', 'down', 'left', 'menu', 'nextTab', 'prevTab', 'right', 'up'].sort());
  });

  it('auto-repeats a held direction after 400 ms, then every 120 ms', () => {
    mapper.update(pad([13]), 0);
    expect(mapper.update(pad([13]), REPEAT_DELAY_MS - 1)).toEqual([]);
    expect(mapper.update(pad([13]), REPEAT_DELAY_MS)).toEqual([{ action: 'down', kind: 'repeat', source: 'pad' }]);
    expect(mapper.update(pad([13]), REPEAT_DELAY_MS + REPEAT_INTERVAL_MS - 1)).toEqual([]);
    expect(mapper.update(pad([13]), REPEAT_DELAY_MS + REPEAT_INTERVAL_MS)).toEqual([
      { action: 'down', kind: 'repeat', source: 'pad' },
    ]);
  });

  it('does not repeat non-direction buttons', () => {
    mapper.update(pad([0]), 0);
    expect(mapper.update(pad([0]), 2000)).toEqual([]);
  });

  it('ignores stick values inside the 0.5 deadzone', () => {
    expect(mapper.update(pad([], [0.49, -0.3]), 0)).toEqual([]);
    expect(mapper.update(pad([], [0.6, 0]), 16)).toEqual([{ action: 'right', kind: 'press', source: 'pad' }]);
  });

  it('uses only the dominant stick axis', () => {
    expect(mapper.update(pad([], [0.6, -0.9]), 0)).toEqual([{ action: 'up', kind: 'press', source: 'pad' }]);
  });

  it('merges stick and D-pad: a direction is held while either holds it', () => {
    mapper.update(pad([14]), 0);
    // D-pad released, stick now holds left: no release, no new press.
    expect(mapper.update(pad([], [-0.8, 0]), 16)).toEqual([]);
    expect(mapper.update(pad(), 32)).toEqual([{ action: 'left', kind: 'release', source: 'pad' }]);
  });
});
