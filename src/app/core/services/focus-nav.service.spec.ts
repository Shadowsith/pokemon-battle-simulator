import { TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { InputEvent, UiAction } from '../input/ui-action';
import { FocusNavService } from './focus-nav.service';
import { GamepadService } from './gamepad.service';

describe('FocusNavService', () => {
  let events: Subject<InputEvent>;
  let nav: FocusNavService;
  let fixture: HTMLElement;

  const press = (action: UiAction, kind: InputEvent['kind'] = 'press'): void =>
    events.next({ action, kind, source: 'pad' });

  function button(label: string, style = ''): HTMLButtonElement {
    const b = document.createElement('button');
    b.textContent = label;
    b.id = label;
    b.style.cssText = `position:absolute;width:80px;height:30px;${style}`;
    return b;
  }

  beforeEach(() => {
    events = new Subject<InputEvent>();
    TestBed.configureTestingModule({
      providers: [{ provide: GamepadService, useValue: { events$: events.asObservable() } }],
    });
    fixture = document.createElement('div');
    fixture.setAttribute('data-pad-scope', '');
    fixture.style.cssText = 'position:relative;width:400px;height:200px;';
    document.body.appendChild(fixture);
    nav = TestBed.inject(FocusNavService);
  });

  afterEach(() => {
    fixture.remove();
    document.documentElement.classList.remove('pad-nav');
  });

  it('turns nav mode on with input and off on pointerdown', () => {
    expect(nav.navMode()).toBeFalse();
    press('down', 'release');
    expect(nav.navMode()).toBeTrue();
    expect(document.documentElement.classList).toContain('pad-nav');
    document.dispatchEvent(new Event('pointerdown'));
    expect(nav.navMode()).toBeFalse();
  });

  it('uses the scope element and only focuses on the first direction press', () => {
    const a = button('a', 'left:0;top:0');
    const b = button('b', 'left:100px;top:0');
    fixture.append(a, b);
    expect(nav.currentScope()).toBe(fixture);
    press('right');
    expect(document.activeElement).toBe(a);
    expect(a.classList).toContain('pad-focused');
    press('right');
    expect(document.activeElement).toBe(b);
    expect(a.classList).not.toContain('pad-focused');
  });

  it('prefers [data-pad-autofocus] and skips disabled elements', () => {
    const a = button('a', 'left:0;top:0');
    a.disabled = true;
    const b = button('b', 'left:100px;top:0');
    const c = button('c', 'left:200px;top:0');
    c.setAttribute('data-pad-autofocus', '');
    fixture.append(a, b, c);
    press('down');
    expect(document.activeElement).toBe(c);
    press('left');
    expect(document.activeElement).toBe(b);
    press('left');
    expect(document.activeElement).toBe(b);
  });

  it('clicks the focused element on confirm', () => {
    const a = button('a', 'left:0;top:0');
    const clicked = jasmine.createSpy('click');
    a.addEventListener('click', clicked);
    fixture.append(a);
    press('confirm'); // first press only focuses
    expect(clicked).not.toHaveBeenCalled();
    press('confirm');
    expect(clicked).toHaveBeenCalledTimes(1);
  });

  it('asks handlers newest first and stops at the one that handles', () => {
    const order: string[] = [];
    const offOld = nav.register({ onAction: () => (order.push('old'), false) });
    const offNew = nav.register({ onAction: () => (order.push('new'), true) });
    press('back');
    expect(order).toEqual(['new']);
    offNew();
    press('back');
    expect(order).toEqual(['new', 'old']);
    offOld();
  });

  it('passes release events to handlers', () => {
    const seen: InputEvent[] = [];
    const off = nav.register({ onAction: (ev) => (seen.push(ev), false) });
    press('confirm', 'release');
    expect(seen.map((e) => e.kind)).toEqual(['release']);
    off();
  });

  it('back clicks an overlay scope itself only when it is data-pad-scope="overlay"', () => {
    const overlayClick = jasmine.createSpy('overlay');
    fixture.addEventListener('click', overlayClick);
    expect(() => press('back')).not.toThrow();
    expect(overlayClick).not.toHaveBeenCalled();
    fixture.setAttribute('data-pad-scope', 'overlay');
    press('back');
    expect(overlayClick).toHaveBeenCalledTimes(1);
  });

  it('back prefers [data-pad-back], then a .back-link, over the overlay backdrop', () => {
    fixture.setAttribute('data-pad-scope', 'overlay');
    const overlayClick = jasmine.createSpy('overlay');
    fixture.addEventListener('click', overlayClick);
    const link = button('link', 'left:0;top:0');
    link.className = 'back-link';
    const linkClick = jasmine.createSpy('link');
    link.addEventListener('click', (e) => (linkClick(), e.stopPropagation()));
    fixture.append(link);
    press('back');
    expect(linkClick).toHaveBeenCalledTimes(1);

    const close = button('close', 'left:100px;top:0');
    close.setAttribute('data-pad-back', '');
    const closeClick = jasmine.createSpy('close');
    close.addEventListener('click', (e) => (closeClick(), e.stopPropagation()));
    fixture.append(close);
    press('back');
    expect(closeClick).toHaveBeenCalledTimes(1);
    expect(linkClick).toHaveBeenCalledTimes(1);
    expect(overlayClick).not.toHaveBeenCalled();
  });

  it('keeps the outer focusable when focusables are nested', () => {
    const outer = document.createElement('div');
    outer.setAttribute('data-pad-focusable', '');
    outer.tabIndex = 0;
    outer.style.cssText = 'position:absolute;left:0;top:0;width:100px;height:40px;';
    outer.appendChild(button('inner', 'left:0;top:0'));
    fixture.append(outer);
    press('down');
    expect(document.activeElement).toBe(outer);
  });
});
