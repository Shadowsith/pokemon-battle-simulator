import { TestBed } from '@angular/core/testing';
import { provideTranslateService } from '@ngx-translate/core';
import { InputEvent, PadHandler, UiAction } from '../../../core/input/ui-action';
import { L, LogLine } from '../../../core/battle/log-line';
import { BattleLogEntry } from '../../../core/battle/engine/battle-log-book';
import { FocusNavService } from '../../../core/services/focus-nav.service';
import { LogTextService } from '../../../core/services/log-text.service';
import { BattleLogDialogComponent } from './battle-log-dialog.component';

describe('BattleLogDialogComponent', () => {
  let handlers: PadHandler[];
  let unregistered: number;

  const create = (entries: BattleLogEntry[]) => {
    const fixture = TestBed.createComponent(BattleLogDialogComponent);
    fixture.componentRef.setInput('entries', entries);
    fixture.detectChanges();
    return fixture;
  };
  const press = (action: UiAction, kind: InputEvent['kind'] = 'press'): boolean =>
    handlers[handlers.length - 1].onAction({ action, kind, source: 'pad' });

  beforeEach(() => {
    handlers = [];
    unregistered = 0;
    TestBed.configureTestingModule({
      providers: [
        provideTranslateService(),
        {
          provide: FocusNavService,
          useValue: {
            register: (h: PadHandler) => {
              handlers.push(h);
              return () => unregistered++;
            },
          },
        },
        {
          provide: LogTextService,
          useValue: { render: (line: LogLine | null) => (line && 'key' in line ? line.key : '') },
        },
      ],
    });
  });

  it('shows every line, grouped by round', () => {
    const el: HTMLElement = create([
      { turn: 0, line: L('go') },
      { turn: 1, line: L('uses') },
      { turn: 1, line: L('hit') },
      { turn: 2, line: L('faint') },
    ]).nativeElement;
    expect(el.querySelectorAll('.log-round').length).toBe(3);
    const lines = Array.from(el.querySelectorAll('.log-line')).map((li) => li.textContent?.trim());
    expect(lines).toEqual(['go', 'uses', 'hit', 'faint']);
    expect(el.querySelector('.log-empty')).toBeNull();
  });

  it('shows the empty hint without lines', () => {
    const el: HTMLElement = create([]).nativeElement;
    expect(el.querySelector('.log-empty')).not.toBeNull();
    expect(el.querySelectorAll('.log-line').length).toBe(0);
  });

  it('closes on the close button and on the backdrop, not on the sheet', () => {
    const fixture = create([{ turn: 1, line: L('a') }]);
    let closed = 0;
    fixture.componentInstance.closed.subscribe(() => closed++);
    const el: HTMLElement = fixture.nativeElement;
    (el.querySelector('.log-sheet') as HTMLElement).click();
    expect(closed).toBe(0);
    (el.querySelector('.log-close') as HTMLElement).click();
    expect(closed).toBe(1);
    (el.querySelector('.log-overlay') as HTMLElement).click();
    expect(closed).toBe(2);
  });

  it('takes all pad input while open: back closes, directions scroll', () => {
    const fixture = create([{ turn: 1, line: L('a') }]);
    let closed = 0;
    fixture.componentInstance.closed.subscribe(() => closed++);
    expect(press('down')).toBeTrue();
    expect(press('left')).toBeTrue();
    expect(press('nextTab')).toBeTrue();
    expect(closed).toBe(0);
    expect(press('back', 'release')).toBeTrue();
    expect(closed).toBe(0);
    expect(press('back')).toBeTrue();
    expect(closed).toBe(1);
  });

  it('removes its pad handler when it goes away', () => {
    const fixture = create([]);
    fixture.destroy();
    expect(unregistered).toBe(1);
  });
});
