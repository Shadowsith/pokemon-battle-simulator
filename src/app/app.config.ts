import { provideHttpClient } from '@angular/common/http';
import {
  ApplicationConfig,
  Injector,
  inject,
  provideAppInitializer,
  provideBrowserGlobalErrorListeners,
  provideZoneChangeDetection,
} from '@angular/core';
import { provideRouter } from '@angular/router';
import { provideIonicAngular } from '@ionic/angular/standalone';
import { provideTranslateService } from '@ngx-translate/core';
import { provideTranslateHttpLoader } from '@ngx-translate/http-loader';

import { routes } from './app.routes';
import { DEFAULT_LANGUAGE, SUPPORTED_LANGUAGES } from './core/models/language.model';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideZoneChangeDetection({ eventCoalescing: true }),
    provideIonicAngular({}),
    provideHttpClient(),
    provideTranslateService({
      langs: [...SUPPORTED_LANGUAGES],
      fallbackLang: DEFAULT_LANGUAGE,
      loader: provideTranslateHttpLoader({ prefix: 'assets/i18n/', suffix: '.json' }),
    }),
    provideRouter(routes),
    // Fresh install: seed the "Zufallsteam". Fire and forget, so bootstrap never waits for the
    // roll; imported lazily so the dex / @pkmn/sim stay out of the initial bundle.
    provideAppInitializer(() => {
      const injector = inject(Injector);
      void import('./core/services/random-team.service')
        .then((m) => injector.get(m.RandomTeamService).ensureDefault())
        .catch((err) => console.error(err));
    }),
  ],
};
