import { KeyboardMapper } from './keyboard-mapper';

describe('KeyboardMapper', () => {
  const mapper = new KeyboardMapper();
  let fixture: HTMLElement;

  beforeEach(() => {
    fixture = document.createElement('div');
    document.body.appendChild(fixture);
  });
  afterEach(() => fixture.remove());

  function keyOn(target: Element, init: KeyboardEventInit): KeyboardEvent {
    const ev = new KeyboardEvent('keydown', { bubbles: true, ...init });
    Object.defineProperty(ev, 'target', { value: target });
    return ev;
  }

  it('maps arrows, confirm, back, menu and tab keys', () => {
    const cases: [string, string][] = [
      ['ArrowUp', 'up'], ['ArrowDown', 'down'], ['ArrowLeft', 'left'], ['ArrowRight', 'right'],
      ['Enter', 'confirm'], ['Space', 'confirm'], ['Escape', 'back'], ['Backspace', 'back'],
      ['KeyM', 'menu'], ['PageUp', 'prevTab'], ['PageDown', 'nextTab'],
    ];
    for (const [code, action] of cases) {
      expect(mapper.map(keyOn(fixture, { code }), 'press')).withContext(code).toEqual({ action: action as never, kind: 'press', source: 'key' });
    }
    expect(mapper.map(keyOn(fixture, { code: 'KeyA' }), 'press')).toBeNull();
  });

  it('maps key-up to release', () => {
    expect(mapper.map(keyOn(fixture, { code: 'Enter' }), 'release')?.kind).toBe('release');
  });

  it('turns key repeat into repeat for directions and drops it for other keys', () => {
    expect(mapper.map(keyOn(fixture, { code: 'ArrowDown', repeat: true }), 'press')?.kind).toBe('repeat');
    expect(mapper.map(keyOn(fixture, { code: 'Enter', repeat: true }), 'press')).toBeNull();
  });

  it('ignores keys typed into text fields', () => {
    const text = document.createElement('input');
    const area = document.createElement('textarea');
    const ionInput = document.createElement('ion-input');
    const inner = document.createElement('span');
    ionInput.appendChild(inner);
    fixture.append(text, area, ionInput);
    for (const target of [text, area, inner]) {
      expect(mapper.map(keyOn(target, { code: 'ArrowLeft' }), 'press')).toBeNull();
      expect(mapper.map(keyOn(target, { code: 'Backspace' }), 'press')).toBeNull();
    }
  });

  it('still maps keys on non-text inputs such as a range', () => {
    const range = document.createElement('input');
    range.type = 'range';
    fixture.appendChild(range);
    expect(mapper.map(keyOn(range, { code: 'ArrowLeft' }), 'press')?.action).toBe('left');
  });
});
