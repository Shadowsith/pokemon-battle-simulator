import { TestBed } from '@angular/core/testing';
import { ThemeService } from './theme.service';

describe('ThemeService', () => {
  beforeEach(() => {
    localStorage.clear();
    document.documentElement.classList.remove('ion-palette-dark');
    TestBed.configureTestingModule({});
  });

  afterEach(() => {
    document.documentElement.classList.remove('ion-palette-dark');
  });

  it('applies the ion-palette-dark class and persists the dark theme', () => {
    const service = TestBed.inject(ThemeService);
    service.setTheme('dark');
    expect(document.documentElement.classList.contains('ion-palette-dark')).toBeTrue();
    expect(service.dark()).toBeTrue();
    expect(localStorage.getItem('pbs.settings.theme')).toBe('dark');
  });

  it('removes the palette class again for the light theme', () => {
    const service = TestBed.inject(ThemeService);
    service.setTheme('dark');
    service.setTheme('light');
    expect(document.documentElement.classList.contains('ion-palette-dark')).toBeFalse();
    expect(service.dark()).toBeFalse();
    expect(localStorage.getItem('pbs.settings.theme')).toBe('light');
  });

  it('restores a persisted theme on construction', () => {
    localStorage.setItem('pbs.settings.theme', 'dark');
    const service = TestBed.inject(ThemeService);
    expect(service.current()).toBe('dark');
    expect(document.documentElement.classList.contains('ion-palette-dark')).toBeTrue();
  });

  it('ignores invalid theme values', () => {
    const service = TestBed.inject(ThemeService);
    service.setTheme('blue' as never);
    expect(service.current()).toBe('system');
    expect(localStorage.getItem('pbs.settings.theme')).toBeNull();
  });
});
