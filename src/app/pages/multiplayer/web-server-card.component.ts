import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { IonButton, IonSelect, IonSelectOption } from '@ionic/angular/standalone';
import { TranslatePipe } from '@ngx-translate/core';
import { SessionService } from '../../core/multiplayer/session.service';
import { QrCodeComponent } from '../../shared/qr-code/qr-code.component';

/**
 * The "Für Safari / Browser öffnen" card of the host (docs/local-webserver-
 * concept.md, 8): QR code, URL to type, address picker and close button.
 * Shown on the idle page and, re-opened, in the lobby for latecomers.
 */
@Component({
  selector: 'app-web-server-card',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [IonButton, IonSelect, IonSelectOption, QrCodeComponent, TranslatePipe],
  styles: [
    `
      /* Own styles, not the page's: emulated view encapsulation does not
         reach into this child component (the lobby reuses the card too). */
      .mp-webserver {
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 8px;
        padding: 12px;
        margin-bottom: 12px;
        border: 1px solid var(--ion-color-light-shade);
        border-radius: 8px;
        text-align: center;

        .mp-note {
          margin: 0;
          color: var(--ion-color-medium);
        }

        .mp-format {
          margin-bottom: 12px;
        }
      }

      .mp-url {
        margin: 0;
        font-family: monospace;
        word-break: break-all;
      }

      .mp-webserver-actions {
        display: flex;
        align-items: center;
        gap: 12px;
        flex-wrap: wrap;
        justify-content: center;
      }
    `,
  ],
  template: `
    <section class="mp-webserver">
      @if (session.webServer(); as server) { @if (url(); as joinUrl) {
      <app-qr-code [text]="joinUrl" />
      <p class="mp-url">{{ joinUrl }}</p>
      }
      <p class="mp-note">{{ 'multiplayer.webServer.help' | translate }}</p>
      @if (session.webAddresses().length === 0) {
      <p class="mp-note">{{ 'multiplayer.webServer.noAddress' | translate }}</p>
      } @else if (session.webAddresses().length > 1) {
      <ion-select
        [label]="'multiplayer.webServer.address' | translate"
        [value]="session.selectedWebAddress()?.ip"
        (ionChange)="selectAddress($event)"
        interface="popover"
        class="mp-format"
      >
        @for (a of session.webAddresses(); track a.ip) {
        <ion-select-option [value]="a.ip">{{ a.iface }} · {{ a.ip }}</ion-select-option>
        }
      </ion-select>
      }
      <div class="mp-webserver-actions">
        <ion-button size="small" fill="outline" (click)="refresh()">{{
          'multiplayer.webServer.refresh' | translate
        }}</ion-button>
        @if (url(); as joinUrl) {
        <ion-button size="small" fill="outline" (click)="copy(joinUrl)">{{
          (copied() ? 'multiplayer.webServer.copied' : 'multiplayer.webServer.copy') | translate
        }}</ion-button>
        }
        @if (webGuests() > 0) {
        <span class="mp-note">{{
          'multiplayer.webServer.guests' | translate : { count: webGuests() }
        }}</span>
        }
        <ion-button size="small" fill="outline" color="medium" (click)="close()">{{
          'multiplayer.webServer.close' | translate
        }}</ion-button>
      </div>
      } @else {
      <ion-button expand="block" fill="outline" (click)="open()">{{
        'multiplayer.webServer.open' | translate
      }}</ion-button>
      }
    </section>
  `,
})
export class WebServerCardComponent {
  readonly session = inject(SessionService);

  /** Brief feedback of the copy button; false again shortly after. */
  readonly copied = signal(false);
  private copiedTimer: ReturnType<typeof setTimeout> | null = null;

  /** The join URL of the selected interface (null while no address is known). */
  url(): string | null {
    const server = this.session.webServer();
    const address = this.session.selectedWebAddress() ?? this.session.webAddresses()[0];
    if (!server || !address) return null;
    return `http://${address.ip}:${server.port}/multiplayer?k=${server.token}`;
  }

  /** Connected browser guests (lobby seats with a "wN" peer). */
  webGuests(): number {
    return this.session.lobby()?.seats.filter((s) => s.peer?.startsWith('w')).length ?? 0;
  }

  open(): void {
    void this.session.openWebServer();
  }

  close(): void {
    void this.session.closeWebServer();
  }

  refresh(): void {
    void this.session.refreshWebAddresses();
  }

  /** Puts the join URL on the clipboard; shows "Kopiert" briefly. */
  copy(joinUrl: string): void {
    void this.writeClipboard(joinUrl).then((ok) => {
      if (!ok) return;
      this.copied.set(true);
      if (this.copiedTimer) clearTimeout(this.copiedTimer);
      this.copiedTimer = setTimeout(() => this.copied.set(false), 1500);
    });
  }

  /** The async clipboard API needs a secure context; old WebViews fall back to execCommand. */
  private async writeClipboard(text: string): Promise<boolean> {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      const area = document.createElement('textarea');
      area.value = text;
      area.style.position = 'fixed';
      area.style.opacity = '0';
      document.body.appendChild(area);
      area.select();
      const ok = document.execCommand('copy');
      area.remove();
      return ok;
    }
  }

  selectAddress(ev: Event): void {
    const ip = (ev as CustomEvent<{ value: string }>).detail.value;
    const address = this.session.webAddresses().find((a) => a.ip === ip);
    if (address) this.session.selectWebAddress(address);
  }
}
