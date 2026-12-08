import { ComponentFixture, TestBed } from '@angular/core/testing';
import { QrCodeComponent } from './qr-code.component';

describe('QrCodeComponent', () => {
  let fixture: ComponentFixture<QrCodeComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({ imports: [QrCodeComponent] }).compileComponents();
    fixture = TestBed.createComponent(QrCodeComponent);
  });

  it('renders a canvas QR code for the join URL', async () => {
    fixture.componentRef.setInput('text', 'http://192.168.52.1:8642/multiplayer?k=abc123');
    fixture.detectChanges();
    await fixture.whenStable();
    const el: HTMLElement = fixture.nativeElement;
    const canvas: HTMLCanvasElement | null = el.querySelector('canvas');
    expect(canvas).toBeTruthy();
    // ng-qrcode draws the modules asynchronously: a rendered code has pixels.
    const ctx = canvas!.getContext('2d')!;
    const { data } = ctx.getImageData(0, 0, canvas!.width, canvas!.height);
    const dark = Array.from(data).filter((v, i) => i % 4 === 0 && v === 0).length;
    expect(dark).toBeGreaterThan(0);
  });

  it('renders nothing for empty input', () => {
    fixture.componentRef.setInput('text', '');
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('canvas')).toBeNull();
  });
});
