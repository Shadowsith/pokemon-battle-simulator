import { ChangeDetectionStrategy, Component, Input } from '@angular/core';
import { QrCodeComponent as NgQrCodeComponent } from 'ng-qrcode';

/**
 * A QR code on a white card (docs/local-webserver-concept.md, 4.5): shared by
 * the Electron and Android hosts, so both show the same join URL. Renders the
 * canvas of `ng-qrcode` with error correction M — enough for the short URL.
 * The canvas scales with the card via CSS.
 */
@Component({
  selector: 'app-qr-code',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [NgQrCodeComponent],
  template: `
    <div class="qr">
      @if (text) {
      <qr-code [value]="text" errorCorrectionLevel="M" [margin]="2" [size]="200" />
      }
    </div>
  `,
  styles: [
    `
      .qr {
        display: inline-block;
        background: #fff;
        padding: 8px;
        border-radius: 8px;
        line-height: 0;
      }
    `,
  ],
})
export class QrCodeComponent {
  @Input({ required: true }) text = '';
}
