import { ComponentFixture, TestBed, discardPeriodicTasks, fakeAsync, tick } from '@angular/core/testing';
import { provideTranslateService } from '@ngx-translate/core';
import { PadHandler } from '../../core/input/ui-action';
import { AudioService } from '../../core/services/audio.service';
import { FocusNavService } from '../../core/services/focus-nav.service';
import { SettingsService } from '../../core/services/settings.service';
import { IntroAttacks } from './intro-attacks';
import { INTRO_FADE_MS, IntroComponent, introStageSize } from './intro.component';

describe('IntroComponent', () => {
  let audio: jasmine.SpyObj<AudioService>;
  let settings: jasmine.SpyObj<SettingsService>;
  let attacks: jasmine.SpyObj<IntroAttacks>;
  let handlers: PadHandler[];
  let fixture: ComponentFixture<IntroComponent>;
  let done: number;
  let reduced: boolean;

  /** Autoplay blocked: the element stays paused, so the intro runs on the wall clock. */
  const pausedMusic = { paused: true, ended: false, error: null, currentTime: 0 } as HTMLAudioElement;

  beforeEach(() => {
    reduced = false;
    spyOn(window, 'matchMedia').and.callFake(
      (q: string) => ({ matches: reduced && q.includes('reduce') }) as MediaQueryList,
    );
    audio = jasmine.createSpyObj<AudioService>('AudioService', [
      'playIntroTheme',
      'fadeOutIntroTheme',
      'playCry',
      'playMove',
      'playHit',
    ]);
    attacks = jasmine.createSpyObj<IntroAttacks>('IntroAttacks', ['preload', 'play']);
    attacks.play.and.resolveTo(true);
    audio.playIntroTheme.and.returnValue(pausedMusic);
    settings = jasmine.createSpyObj<SettingsService>('SettingsService', ['setShowIntro']);
    handlers = [];
    TestBed.configureTestingModule({
      providers: [
        provideTranslateService(),
        { provide: AudioService, useValue: audio },
        { provide: SettingsService, useValue: settings },
        { provide: IntroAttacks, useValue: attacks },
        {
          provide: FocusNavService,
          useValue: {
            register: (h: PadHandler) => {
              handlers.push(h);
              return () => handlers.splice(handlers.indexOf(h), 1);
            },
          },
        },
      ],
    });
  });

  function create(): IntroComponent {
    fixture = TestBed.createComponent(IntroComponent);
    done = 0;
    fixture.componentInstance.done.subscribe(() => done++);
    fixture.detectChanges();
    return fixture.componentInstance;
  }

  function root(): HTMLElement {
    fixture.detectChanges();
    return fixture.nativeElement.querySelector('.intro') as HTMLElement;
  }

  it('advances the beats, fires each cue once and ends at 12 s', fakeAsync(() => {
    const intro = create();
    expect(audio.playIntroTheme).toHaveBeenCalledWith(0);
    expect(root().classList).toContain('beat-iris');
    expect(attacks.preload).toHaveBeenCalled();
    const own = fixture.nativeElement.querySelector('img.own') as HTMLElement;
    const foe = fixture.nativeElement.querySelector('img.foe') as HTMLElement;

    tick(1600);
    expect(intro.beat()).toBe('wide');
    tick(1500); // 3.1 s
    expect(intro.beat()).toBe('faceoff');
    expect(audio.playCry).toHaveBeenCalledOnceWith(intro.pair.a.id);
    tick(800); // 3.9 s
    expect(audio.playCry).toHaveBeenCalledTimes(2);
    expect(audio.playCry.calls.mostRecent().args).toEqual([intro.pair.b.id]);

    tick(1400); // 5.3 s: the Pokémon seen from behind attacks first
    expect(intro.beat()).toBe('shoulder');
    expect(audio.playMove).toHaveBeenCalledOnceWith(intro.pair.a.attack);
    expect(attacks.play).toHaveBeenCalledTimes(1);
    const [moveA, refsA] = attacks.play.calls.mostRecent().args;
    expect(moveA).toBe(intro.pair.a.attack);
    expect(refsA.launchEl).toBe(own);
    expect(refsA.targetEl).toBe(foe);
    expect(refsA.fieldEl.classList).toContain('field');
    expect(audio.playHit).toHaveBeenCalledOnceWith(1);

    tick(3100); // 8.4 s: the opponent has answered with its move
    expect(intro.beat()).toBe('lunge');
    expect(audio.playMove).toHaveBeenCalledTimes(2);
    expect(audio.playMove.calls.mostRecent().args).toEqual([intro.pair.b.attack]);
    const [moveB, refsB] = attacks.play.calls.mostRecent().args;
    expect(moveB).toBe(intro.pair.b.attack);
    expect(refsB.launchEl).toBe(foe);
    expect(refsB.targetEl).toBe(own);
    expect(intro.shaking()).toBeTrue();

    tick(700); // 9.1 s
    expect(intro.beat()).toBe('flash');

    tick(1500); // 10.6 s
    expect(root().classList).toContain('beat-logo');
    expect(fixture.nativeElement.querySelector('.logo')).not.toBeNull();
    expect(done).toBe(0);

    tick(1500); // 12.1 s: the end cue started the fade
    expect(intro.leaving()).toBeTrue();
    expect(audio.fadeOutIntroTheme).toHaveBeenCalledWith(INTRO_FADE_MS);
    tick(INTRO_FADE_MS);
    expect(done).toBe(1);
    expect(audio.playCry).toHaveBeenCalledTimes(2);
    expect(audio.playMove).toHaveBeenCalledTimes(2);
    expect(attacks.play).toHaveBeenCalledTimes(2);
    expect(settings.setShowIntro).not.toHaveBeenCalled();
    fixture.destroy();
  }));

  it('skips straight to the end on a tap', fakeAsync(() => {
    const intro = create();
    tick(2000);
    root().dispatchEvent(new Event('pointerdown'));
    expect(intro.leaving()).toBeTrue();
    expect(audio.fadeOutIntroTheme).toHaveBeenCalled();
    tick(INTRO_FADE_MS);
    expect(done).toBe(1);
    tick(15_000);
    expect(done).toBe(1);
    expect(audio.playCry).not.toHaveBeenCalled();
    fixture.destroy();
  }));

  it('skips on a pad press and consumes every pad event', fakeAsync(() => {
    const intro = create();
    expect(handlers.length).toBe(1);
    expect(handlers[0].onAction({ action: 'down', kind: 'release', source: 'pad' })).toBeTrue();
    expect(intro.leaving()).toBeFalse();
    expect(handlers[0].onAction({ action: 'confirm', kind: 'press', source: 'pad' })).toBeTrue();
    expect(intro.leaving()).toBeTrue();
    tick(INTRO_FADE_MS);
    expect(done).toBe(1);
    fixture.destroy();
    expect(handlers.length).toBe(0);
  }));

  it('reaches the checkbox and the skip button with the pad', fakeAsync(() => {
    const intro = create();
    const box = fixture.nativeElement.querySelector('.dont-show input') as HTMLInputElement;
    const skip = fixture.nativeElement.querySelector('.skip-btn') as HTMLButtonElement;
    const pad = (action: 'left' | 'right' | 'confirm') =>
      handlers[0].onAction({ action, kind: 'press', source: 'pad' });

    pad('left');
    expect(document.activeElement).toBe(box);
    expect(box.classList).toContain('pad-focused');
    pad('confirm'); // ticks the box, does not skip
    expect(intro.dontShowAgain()).toBeTrue();
    expect(intro.leaving()).toBeFalse();

    pad('right');
    expect(document.activeElement).toBe(skip);
    expect(box.classList).not.toContain('pad-focused');
    pad('confirm');
    expect(intro.leaving()).toBeTrue();
    expect(settings.setShowIntro).toHaveBeenCalledOnceWith(false);
    tick(INTRO_FADE_MS);
    fixture.destroy();
  }));

  it('cycles Tab through the two controls without skipping', fakeAsync(() => {
    const intro = create();
    const box = fixture.nativeElement.querySelector('.dont-show input') as HTMLInputElement;
    const skip = fixture.nativeElement.querySelector('.skip-btn') as HTMLButtonElement;
    const tab = (shiftKey = false) => {
      const ev = new KeyboardEvent('keydown', { key: 'Tab', shiftKey, cancelable: true });
      document.dispatchEvent(ev);
      return ev;
    };
    expect(tab().defaultPrevented).toBeTrue();
    expect(document.activeElement).toBe(box);
    tab();
    expect(document.activeElement).toBe(skip);
    tab();
    expect(document.activeElement).toBe(box);
    tab(true);
    expect(document.activeElement).toBe(skip);
    // mapped keys arrive as pad events, so the key listener leaves them alone
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', code: 'ArrowLeft' }));
    expect(intro.leaving()).toBeFalse();
    fixture.destroy();
  }));

  it('skips on any key', fakeAsync(() => {
    const intro = create();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'x' }));
    expect(intro.leaving()).toBeTrue();
    tick(INTRO_FADE_MS);
    fixture.destroy();
  }));

  it('turns the intro off when "don\'t show again" is ticked, without skipping', fakeAsync(() => {
    const intro = create();
    const box = fixture.nativeElement.querySelector('.dont-show input') as HTMLInputElement;
    box.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    box.checked = true;
    box.dispatchEvent(new Event('change'));
    expect(intro.leaving()).toBeFalse();
    expect(settings.setShowIntro).not.toHaveBeenCalled();

    (fixture.nativeElement.querySelector('.skip-btn') as HTMLButtonElement).click();
    expect(settings.setShowIntro).toHaveBeenCalledOnceWith(false);
    tick(INTRO_FADE_MS);
    expect(done).toBe(1);
    fixture.destroy();
  }));

  it('leaves nothing running after destroy', fakeAsync(() => {
    create();
    tick(1000);
    fixture.destroy();
    expect(handlers.length).toBe(0);
    expect(audio.fadeOutIntroTheme).toHaveBeenCalledWith(0);
    tick(15_000);
    expect(audio.playCry).not.toHaveBeenCalled();
    expect(done).toBe(0);
    discardPeriodicTasks();
  }));

  it('follows the music clock while the theme plays', fakeAsync(() => {
    const music = { paused: false, ended: false, error: null, currentTime: 0 };
    audio.playIntroTheme.and.returnValue(music as unknown as HTMLAudioElement);
    const intro = create();
    tick(2000); // the music is still loading: the picture waits
    expect(intro.beat()).toBe('iris');
    music.currentTime = 3.2;
    tick(20);
    expect(intro.beat()).toBe('faceoff');
    expect(audio.playCry).toHaveBeenCalledTimes(1);
    fixture.destroy();
  }));

  it('with reduced motion: starts at the flash hit, shows the logo, ends after 3 s', fakeAsync(() => {
    reduced = true;
    const intro = create();
    expect(intro.reduced).toBeTrue();
    expect(audio.playIntroTheme).toHaveBeenCalledWith(9);
    expect(root().classList).toContain('reduced');
    expect(intro.beat()).toBe('flash');
    tick(1600);
    expect(intro.beat()).toBe('logo');
    tick(1500);
    expect(intro.leaving()).toBeTrue();
    tick(INTRO_FADE_MS);
    expect(done).toBe(1);
    expect(audio.playCry).not.toHaveBeenCalled();
    expect(audio.playMove).not.toHaveBeenCalled();
    expect(attacks.preload).not.toHaveBeenCalled();
    expect(attacks.play).not.toHaveBeenCalled();
    expect(intro.shaking()).toBeFalse();
    fixture.destroy();
  }));

  it('ends at once when a sprite fails to load', fakeAsync(() => {
    const intro = create();
    fixture.nativeElement.querySelector('img.own').dispatchEvent(new Event('error'));
    expect(intro.leaving()).toBeTrue();
    tick(INTRO_FADE_MS);
    expect(done).toBe(1);
    fixture.destroy();
  }));

  it('sizes the stage like the battle field: about 300 px high, at least 360 px wide', () => {
    expect(introStageSize(1280, 720)).toEqual({ w: 1280 / 2.4, h: 300, k: 2.4 });
    const portrait = introStageSize(390, 844);
    expect(portrait.w).toBeCloseTo(360);
    expect(portrait.k).toBeCloseTo(390 / 360);
  });
});
