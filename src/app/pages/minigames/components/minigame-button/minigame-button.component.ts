import { Component, input, output, signal } from '@angular/core';

/**
 * The big action button of a minigame. Uses pointer events (not click) for low
 * latency and reports press / release; a held finger that slides off the
 * button counts as a release. Keyboard input is handled by the page.
 */
@Component({
  selector: 'app-minigame-button',
  standalone: true,
  template: `
    <button
      type="button"
      class="mg-button"
      [class.down]="down() || held()"
      [disabled]="disabled()"
      (pointerdown)="onDown($event)"
      (pointerup)="onUp()"
      (pointercancel)="onUp()"
      (pointerleave)="onUp()"
      (contextmenu)="$event.preventDefault()"
    >
      <span class="label">{{ label() }}</span>
      <small class="hint">{{ hint() }}</small>
    </button>
  `,
  styleUrl: './minigame-button.component.scss',
})
export class MinigameButtonComponent {
  readonly label = input.required<string>();
  readonly hint = input<string>('');
  readonly disabled = input(false);
  /** Shown pressed while the keyboard holds it. */
  readonly held = input(false);
  readonly pressed = output<void>();
  readonly released = output<void>();

  protected readonly down = signal(false);

  protected onDown(ev: PointerEvent): void {
    ev.preventDefault();
    (ev.target as HTMLElement).releasePointerCapture?.(ev.pointerId);
    this.down.set(true);
    this.pressed.emit();
  }

  protected onUp(): void {
    if (!this.down()) return;
    this.down.set(false);
    this.released.emit();
  }
}
