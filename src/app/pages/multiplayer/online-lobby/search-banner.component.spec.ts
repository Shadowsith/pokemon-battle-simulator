import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideTranslateService } from '@ngx-translate/core';
import { LanguageService } from '../../../core/services/language.service';
import { SearchBannerComponent } from './search-banner.component';
import type { OnlineQueueState } from './online-session.api';
import { FakeLanguageService } from './online-lobby.testing';

describe('SearchBannerComponent', () => {
  let fixture: ComponentFixture<SearchBannerComponent>;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideTranslateService(),
        { provide: LanguageService, useValue: new FakeLanguageService() },
      ],
    });
    fixture = TestBed.createComponent(SearchBannerComponent);
    fixture.componentRef.setInput('now', 1_000_000);
  });

  function queue(over: Partial<OnlineQueueState> = {}): OnlineQueueState {
    return { mode: 'pvp-1v1', format: 'singles', since: 958_000, prompt: false, ...over };
  }

  function render(): HTMLElement {
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  it('shows the search with its live elapsed timer', () => {
    fixture.componentRef.setInput('queue', queue());
    expect(render().querySelector('.ol-search-text')?.textContent)
      .toBe('Suche Kampf: PvP 1 gegen 1 · Einzel … 0:42');
  });

  it('emits cancel on the Abbrechen button', () => {
    fixture.componentRef.setInput('queue', queue());
    render();
    let cancelled = 0;
    fixture.componentInstance.cancel.subscribe(() => cancelled++);
    (render().querySelector('ion-button') as HTMLElement).click();
    expect(cancelled).toBe(1);
  });

  it('hides the 3-minute prompt while the service has not raised it', () => {
    fixture.componentRef.setInput('queue', queue({ prompt: false }));
    expect(render().querySelector('.ol-search-prompt')).toBeNull();
  });

  it('asks "Weiter suchen?" after 3 minutes and answers keepSearching / leaveQueue', () => {
    fixture.componentRef.setInput('queue', queue({ prompt: true }));
    const el = render();
    const prompt = el.querySelector('.ol-search-prompt') as HTMLElement;
    expect(prompt).not.toBeNull();
    expect(prompt.textContent).toContain('onlineLobby.queue.prompt');

    let kept = 0;
    let cancelled = 0;
    fixture.componentInstance.keepSearching.subscribe(() => kept++);
    fixture.componentInstance.cancel.subscribe(() => cancelled++);

    const buttons = prompt.querySelectorAll('ion-button');
    (buttons[0] as HTMLElement).click();
    expect(kept).toBe(1);
    (buttons[1] as HTMLElement).click();
    expect(cancelled).toBe(1);
  });
});
