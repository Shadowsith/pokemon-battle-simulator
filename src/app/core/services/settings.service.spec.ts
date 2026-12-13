import { TestBed } from '@angular/core/testing';
import { SettingsService } from './settings.service';

describe('SettingsService showIntro', () => {
  const KEY = 'pbs.settings.showIntro';

  beforeEach(() => {
    localStorage.removeItem(KEY);
    TestBed.configureTestingModule({});
  });

  afterEach(() => localStorage.removeItem(KEY));

  it('shows the intro by default', () => {
    expect(TestBed.inject(SettingsService).showIntro()).toBeTrue();
  });

  it('persists the choice', () => {
    TestBed.inject(SettingsService).setShowIntro(false);
    expect(localStorage.getItem(KEY)).toBe('0');
    TestBed.resetTestingModule();
    expect(TestBed.inject(SettingsService).showIntro()).toBeFalse();

    TestBed.inject(SettingsService).setShowIntro(true);
    TestBed.resetTestingModule();
    expect(TestBed.inject(SettingsService).showIntro()).toBeTrue();
  });

  it("reads 'false' as off (the e2e init script)", () => {
    localStorage.setItem(KEY, 'false');
    expect(TestBed.inject(SettingsService).showIntro()).toBeFalse();
  });
});
