import { TestBed } from '@angular/core/testing';
import { AudioService } from './audio.service';

describe('AudioService battle music', () => {
  let created: HTMLAudioElement[];
  let realAudio: typeof Audio;

  beforeEach(() => {
    created = [];
    realAudio = window.Audio;
    const FakeAudio = function (this: unknown, src?: string) {
      const el = new realAudio(src);
      spyOn(el, 'play').and.returnValue(Promise.resolve());
      spyOn(el, 'pause').and.callThrough();
      created.push(el);
      return el;
    } as unknown as typeof Audio;
    window.Audio = FakeAudio;
    TestBed.configureTestingModule({});
  });

  afterEach(() => {
    window.Audio = realAudio;
  });

  it('leaves no track playing after stop, even once the effects ran after the start', () => {
    const audio = TestBed.inject(AudioService);
    audio.startBattleMusic();
    TestBed.tick(); // the service's effects run after the music started
    audio.stopBattleMusic();
    expect(created.length).toBeGreaterThan(0);
    for (const el of created) expect(el.pause).toHaveBeenCalled();
  });
});
