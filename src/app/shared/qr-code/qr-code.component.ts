import { ChangeDetectionStrategy, Component, Input, OnChanges, inject } from '@angular/core';
import { DomSanitizer, SafeHtml } from '@angular/platform-browser';
import qrcode from 'qrcode-generator';

/**
 * A QR code as inline SVG (docs/local-webserver-concept.md, 4.5): shared by
 * the Electron and Android hosts, so both show the same join URL. Rendered
 * from the MIT-licensed `qrcode-generator`; error correction M is enough for
 * the short URL. SVG scales with the card via CSS.
 */
@Component({
  selector: 'app-qr-code',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<div class="qr" [innerHTML]="svg" [attr.aria-label]="text" role="img"></div>`,
  styles: [
    `
      .qr {
        display: inline-block;
        background: #fff;
        padding: 8px;
        border-radius: 8px;
        line-height: 0;
      }
      .qr :where(svg) {
        width: 200px;
        max-width: 100%;
        height: auto;
        display: block;
      }
    `,
  ],
})
export class QrCodeComponent implements OnChanges {
  @Input({ required: true }) text = '';

  private readonly sanitizer = inject(DomSanitizer);
  svg: SafeHtml = '';

  ngOnChanges(): void {
    this.svg = this.render(this.text);
  }

  private render(text: string): SafeHtml {
    if (!text) return '';
    try {
      const qr = qrcode(0, 'M');
      qr.addData(text);
      qr.make();
      // The SVG is generated here, never from user input.
      return this.sanitizer.bypassSecurityTrustHtml(
        qr.createSvgTag({ cellSize: 4, margin: 0, scalable: true })
      );
    } catch (e) {
      console.warn('[qr] encode failed', e);
      return '';
    }
  }
}
