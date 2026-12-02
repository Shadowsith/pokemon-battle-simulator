import { Component, inject } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { IonApp, IonRouterOutlet } from '@ionic/angular/standalone';
import { LanguageService } from './core/services/language.service';
import { ThemeService } from './core/services/theme.service';

@Component({
  selector: 'app-root',
  imports: [IonApp, IonRouterOutlet],
  templateUrl: './app.html',
  styleUrl: './app.scss',
})
export class App {
  /** Injecting at bootstrap initializes ngx-translate with the persisted/browser language. */
  private readonly language = inject(LanguageService);
  /** Injecting at bootstrap applies the persisted theme to the document. */
  private readonly theme = inject(ThemeService);
}
