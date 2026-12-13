import { Component, computed, inject, input, output } from '@angular/core';
import { IonButton } from '@ionic/angular/standalone';
import { TranslatePipe } from '@ngx-translate/core';
import { LanguageService } from '../../../core/services/language.service';
import type { OnlineQueueState } from './online-session.api';
import { formatElapsed } from './elapsed';

/**
 * The search banner of a running random battle search (doc §F): what is being
 * searched for with a live elapsed timer, and "Abbrechen". After 3 minutes
 * the service raises `queue.prompt`; the banner then asks "Weiter suchen?"
 * with keep-searching / leave-queue as the answer.
 */
@Component({
  selector: 'app-search-banner',
  standalone: true,
  imports: [IonButton, TranslatePipe],
  templateUrl: './search-banner.component.html',
  styleUrl: './search-banner.component.scss',
})
export class SearchBannerComponent {
  private readonly lang = inject(LanguageService);

  readonly queue = input.required<OnlineQueueState>();
  readonly now = input.required<number>();

  readonly cancel = output<void>();
  readonly keepSearching = output<void>();

  readonly elapsed = computed(() => formatElapsed(this.queue().since, this.now()));

  readonly text = computed(() =>
    this.lang.t('onlineLobby.queue.banner', {
      mode: this.lang.t(`multiplayer.mode.${this.queue().mode}`),
      format: this.lang.t(
        this.queue().format === 'doubles' ? 'format.doublesShort' : 'format.singlesShort'
      ),
      time: this.elapsed(),
    })
  );
}
