import { TestBed } from '@angular/core/testing';
import { provideTranslateService } from '@ngx-translate/core';
import { PadHandler } from '../../core/input/ui-action';
import { FocusNavService } from '../../core/services/focus-nav.service';
import { SearchOption, SearchSelectComponent, filterOptions } from './search-select.component';

describe('filterOptions', () => {
  const opts: SearchOption[] = [
    { id: 'flamethrower', label: 'Flammenwurf', hint: 'Fire' },
    { id: 'ember', label: 'Glut', hint: 'Fire' },
    { id: 'wingattack', label: 'Flügelschlag', hint: 'Flying' },
    { id: 'tackle', label: 'Tackle', hint: 'Normal' }
  ];

  it('returns everything (up to the limit) for an empty query', () => {
    expect(filterOptions(opts, '  ').length).toBe(4);
    expect(filterOptions(opts, '', 2).map((o) => o.id)).toEqual(['flamethrower', 'ember']);
  });

  it('matches label case-insensitively, label-prefix matches first', () => {
    expect(filterOptions(opts, 'FL').map((o) => o.id)).toEqual(['flamethrower', 'wingattack']);
    expect(filterOptions(opts, 'schlag').map((o) => o.id)).toEqual(['wingattack']);
  });

  it('also matches the hint', () => {
    expect(filterOptions(opts, 'fire').map((o) => o.id)).toEqual(['flamethrower', 'ember']);
  });
});

describe('SearchSelectComponent pad handling', () => {
  it('registers a handler while open and navigates / picks / closes', () => {
    const handlers: PadHandler[] = [];
    let unregistered = 0;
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
      ],
    });
    const fixture = TestBed.createComponent(SearchSelectComponent);
    fixture.componentRef.setInput('options', [
      { id: 'a', label: 'Alpha' },
      { id: 'b', label: 'Beta' },
    ]);
    const picked: string[] = [];
    fixture.componentInstance.selected.subscribe((id) => picked.push(id));
    fixture.detectChanges();
    expect(handlers.length).toBe(0);

    fixture.componentInstance.onFocus();
    fixture.detectChanges();
    expect(handlers.length).toBe(1);
    const ev = (action: 'up' | 'down' | 'confirm' | 'back') =>
      ({ action, kind: 'press', source: 'pad' }) as const;
    handlers[0].onAction(ev('down'));
    expect(fixture.componentInstance.highlight()).toBe(1);
    handlers[0].onAction(ev('confirm'));
    expect(picked).toEqual(['b']);
    fixture.detectChanges();
    expect(unregistered).toBe(1);
  });
});
