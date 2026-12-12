import { Component, inject, signal } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { IonApp, IonRouterOutlet } from '@ionic/angular/standalone';
import { ButtonColorService } from './core/services/button-color.service';
import { FocusNavService } from './core/services/focus-nav.service';
import { LanguageService } from './core/services/language.service';
import { SettingsService } from './core/services/settings.service';
import { ThemeService } from './core/services/theme.service';
import { IntroComponent } from './shared/intro/intro.component';

@Component({
  selector: 'app-root',
  imports: [IonApp, IonRouterOutlet, IntroComponent],
  templateUrl: './app.html',
  styleUrl: './app.scss',
})
export class App {
  /** Injecting at bootstrap initializes ngx-translate with the persisted/browser language. */
  private readonly language = inject(LanguageService);
  /** Injecting at bootstrap applies the persisted theme to the document. */
  private readonly theme = inject(ThemeService);
  /** Injecting at bootstrap applies the persisted button color to the document. */
  private readonly buttonColor = inject(ButtonColorService);
  /** Injecting at bootstrap starts gamepad / keyboard navigation (it pulls in GamepadService). */
  private readonly focusNav = inject(FocusNavService);

  /** The opening intro plays on a cold start of the start screen only, unless turned off. */
  readonly showIntro = signal(inject(SettingsService).showIntro() && isColdStartOnStartRoute());
}

/** Whether the app was opened on `''` or `/start` (read before the router's redirect runs). */
function isColdStartOnStartRoute(): boolean {
  if (typeof location === 'undefined') return false;
  const path = location.pathname.replace(/\/+$/, '');
  return path === '' || path === '/start';
}
