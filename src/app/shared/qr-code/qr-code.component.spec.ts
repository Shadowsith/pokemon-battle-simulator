import { ComponentFixture, TestBed } from '@angular/core/testing';
import { QrCodeComponent } from './qr-code.component';

describe('QrCodeComponent', () => {
  let fixture: ComponentFixture<QrCodeComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({ imports: [QrCodeComponent] }).compileComponents();
    fixture = TestBed.createComponent(QrCodeComponent);
  });

  it('renders an SVG QR code for the join URL', () => {
    fixture.componentRef.setInput('text', 'http://192.168.52.1:8642/multiplayer?k=abc123');
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelector('svg')).toBeTruthy();
    // Error correction M fits the short URL: version 3 (29 modules) is plenty.
    const svg = el.querySelector('svg')!;
    expect(svg.getAttribute('viewBox')).toMatch(/^0 0 \d+ \d+$/);
  });

  it('renders nothing for empty input', () => {
    fixture.componentRef.setInput('text', '');
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('svg')).toBeNull();
  });
});
