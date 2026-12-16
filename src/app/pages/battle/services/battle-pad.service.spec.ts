import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { FocusNavService } from '../../../core/services/focus-nav.service';
import { InputEvent, PadHandler, UiAction } from '../../../core/input/ui-action';
import { BattlePhase, MenuState } from '../battle.types';
import { BattlePad, BattlePadActions, PadPockets } from './battle-pad.service';
import { BattleStateService } from './battle-state.service';

describe('BattlePad', () => {
  let handler: PadHandler | null;
  let unregister: jasmine.Spy;
  let nav: { register: jasmine.Spy; refocusSoon: jasmine.Spy };
  let state: {
    phase: ReturnType<typeof signal<BattlePhase>>;
    menuState: ReturnType<typeof signal<MenuState>>;
    isAnimating: ReturnType<typeof signal<boolean>>;
    replacingPos: ReturnType<typeof signal<0 | 1 | null>>;
  };
  let actions: jasmine.SpyObj<BattlePadActions>;
  let pad: BattlePad;

  const press = (action: UiAction, kind: InputEvent['kind'] = 'press'): boolean =>
    handler!.onAction({ action, kind, source: 'pad' });

  beforeEach(() => {
    handler = null;
    unregister = jasmine.createSpy('unregister');
    nav = {
      register: jasmine.createSpy('register').and.callFake((h: PadHandler) => {
        handler = h;
        return unregister;
      }),
      refocusSoon: jasmine.createSpy('refocusSoon'),
    };
    state = {
      phase: signal<BattlePhase>('fight'),
      menuState: signal<MenuState>('main'),
      isAnimating: signal(false),
      replacingPos: signal<0 | 1 | null>(null),
    };
    actions = jasmine.createSpyObj<BattlePadActions>('actions', ['backToMain', 'closeBag', 'beginFight', 'openEventLog']);
    TestBed.configureTestingModule({
      providers: [
        BattlePad,
        { provide: FocusNavService, useValue: nav },
        { provide: BattleStateService, useValue: state },
      ],
    });
    pad = TestBed.inject(BattlePad);
    pad.attach(actions);
  });

  it('Start / M opens the event log, except on the intro', () => {
    expect(press('menu')).toBeTrue();
    expect(actions.openEventLog).toHaveBeenCalledTimes(1);
    expect(press('menu', 'repeat')).toBeTrue();
    expect(actions.openEventLog).toHaveBeenCalledTimes(1);
    state.isAnimating.set(true);
    expect(press('menu')).toBeTrue();
    expect(actions.openEventLog).toHaveBeenCalledTimes(2);
    state.phase.set('result');
    expect(press('menu')).toBeTrue();
    expect(actions.openEventLog).toHaveBeenCalledTimes(3);
    state.phase.set('intro');
    expect(press('menu')).toBeTrue();
    expect(actions.openEventLog).toHaveBeenCalledTimes(3);
  });

  it('registers a handler on attach', () => {
    expect(nav.register).toHaveBeenCalledTimes(1);
    expect(handler).not.toBeNull();
  });

  it('back in the fight menu goes back to the main menu', () => {
    state.menuState.set('fight');
    expect(press('back')).toBeTrue();
    expect(actions.backToMain).toHaveBeenCalledTimes(1);
  });

  it('back in the bag closes the bag', () => {
    state.menuState.set('bag');
    expect(press('back')).toBeTrue();
    expect(actions.closeBag).toHaveBeenCalledTimes(1);
    expect(actions.backToMain).not.toHaveBeenCalled();
  });

  it('back during a forced replacement does nothing', () => {
    state.menuState.set('pokemon');
    state.replacingPos.set(0);
    expect(press('back')).toBeTrue();
    expect(actions.backToMain).not.toHaveBeenCalled();
  });

  it('back in the main menu is left to the default', () => {
    expect(press('back')).toBeFalse();
    expect(actions.backToMain).not.toHaveBeenCalled();
  });

  it('swallows input while animating', () => {
    state.menuState.set('fight');
    state.isAnimating.set(true);
    expect(press('confirm')).toBeTrue();
    expect(press('down')).toBeTrue();
    expect(press('left', 'repeat')).toBeTrue();
    expect(press('back')).toBeTrue();
    expect(actions.backToMain).not.toHaveBeenCalled();
  });

  it('confirm on the intro begins the fight, other input is swallowed', () => {
    state.phase.set('intro');
    expect(press('down')).toBeTrue();
    expect(actions.beginFight).not.toHaveBeenCalled();
    expect(press('confirm')).toBeTrue();
    expect(actions.beginFight).toHaveBeenCalledTimes(1);
  });

  it('lets release events pass through', () => {
    state.menuState.set('fight');
    expect(press('back', 'release')).toBeFalse();
    state.isAnimating.set(true);
    expect(press('confirm', 'release')).toBeFalse();
    state.phase.set('intro');
    expect(press('confirm', 'release')).toBeFalse();
    expect(actions.backToMain).not.toHaveBeenCalled();
    expect(actions.beginFight).not.toHaveBeenCalled();
  });

  it('leaves the result screen to the default', () => {
    state.phase.set('result');
    expect(press('confirm')).toBeFalse();
    expect(press('back')).toBeFalse();
  });

  it('L1 / R1 cycle the bag pockets', () => {
    const pockets = jasmine.createSpyObj<PadPockets>('pockets', ['cyclePocket']);
    pad.setPockets(pockets);
    state.menuState.set('bag');
    expect(press('nextTab')).toBeTrue();
    expect(press('prevTab')).toBeTrue();
    expect(pockets.cyclePocket.calls.allArgs()).toEqual([[1], [-1]]);
  });

  it('refocuses when the menu changes and when the animation ends', () => {
    TestBed.tick();
    nav.refocusSoon.calls.reset();
    state.isAnimating.set(true);
    state.menuState.set('fight');
    TestBed.tick();
    expect(nav.refocusSoon).not.toHaveBeenCalled();
    state.isAnimating.set(false);
    TestBed.tick();
    expect(nav.refocusSoon).toHaveBeenCalledTimes(1);
  });

  it('remembers the last used move', () => {
    pad.rememberMove('tackle');
    expect(pad.lastMoveId()).toBe('tackle');
  });
});
