import { Component, input, output, signal } from '@angular/core';
import { IonIcon } from '@ionic/angular/standalone';

/** One pad button: a direction id plus its icon. */
export interface PadButton {
  id: string;
  icon: string;
}

/**
 * The direction pad of a minigame with several buttons (e.g. "Nachmacher"):
 * one big 2x2 grid of buttons. Pointer events (not click) for low latency;
 * a held finger that slides off counts as a release. Keyboard is handled by
 * the page and mirrored through `held`.
 */
@Component({
  selector: 'app-minigame-pad',
  standalone: true,
  imports: [IonIcon],
  template: `
    <div class="pad">
      @for (b of buttons(); track b.id) {
        <button
          type="button"
          class="pad-btn"
          [class.down]="down().has(b.id) || held().includes(b.id)"
          [disabled]="disabled()"
          [attr.aria-label]="b.id"
          (pointerdown)="onDown($event, b.id)"
          (pointerup)="onUp(b.id)"
          (pointercancel)="onUp(b.id)"
          (pointerleave)="onUp(b.id)"
          (contextmenu)="$event.preventDefault()"
        >
          <ion-icon [name]="b.icon" />
        </button>
      }
    </div>
  `,
  styleUrl: './minigame-pad.component.scss',
})
export class MinigamePadComponent {
  readonly buttons = input.required<readonly PadButton[]>();
  readonly disabled = input(false);
  /** Button ids currently held via keyboard (shown pressed). */
  readonly held = input<readonly string[]>([]);
  readonly pressed = output<string>();
  readonly released = output<string>();

  protected readonly down = signal<ReadonlySet<string>>(new Set());

  protected onDown(ev: PointerEvent, id: string): void {
    ev.preventDefault();
    (ev.target as HTMLElement).releasePointerCapture?.(ev.pointerId);
    if (this.down().has(id)) return;
    this.down.update((s) => new Set(s).add(id));
    this.pressed.emit(id);
  }

  protected onUp(id: string): void {
    if (!this.down().has(id)) return;
    this.down.update((s) => {
      const next = new Set(s);
      next.delete(id);
      return next;
    });
    this.released.emit(id);
  }
}
