import { DestroyRef, Directive, ElementRef, computed, effect, inject, input, signal } from '@angular/core';
import { TrainerImageService } from '../../core/services/trainer-image.service';
import { ArtworkRenderer, Fit } from './artwork-renderer';

/**
 * `<img [appTrainerImage]="trainerId">`: shows the trainer's artwork or pixel
 * sprite (see TrainerImageService) and marks artwork with the global
 * `trainer-artwork` class, which turns off the sprites' pixelated rendering.
 * Pages size `.trainer-artwork` boxes 3:4 where the artwork is shown large.
 *
 * Artwork is swapped, once the image is on screen, for a copy that
 * ArtworkRenderer crops to the figure and scales to the box's device pixels
 * (honouring `object-fit: cover`). The box must have a fixed size (CSS or
 * width / height attributes), as it is measured to pick the render size.
 */
@Directive({
  selector: 'img[appTrainerImage]',
  standalone: true,
  host: {
    '[src]': 'src()',
    '[class.trainer-artwork]': 'artwork()'
  }
})
export class TrainerImageDirective {
  private readonly images = inject(TrainerImageService);
  private readonly renderer = inject(ArtworkRenderer);
  private readonly el: HTMLImageElement = inject(ElementRef).nativeElement;

  readonly appTrainerImage = input.required<string>();

  protected readonly artwork = computed(() => this.images.showsArtwork(this.appTrainerImage()));
  private readonly original = computed(() => this.images.path(this.appTrainerImage()));
  private readonly box = signal<{ w: number; h: number } | null>(null);
  private readonly visible = signal(false);
  private readonly rendered = signal<{ from: string; url: string } | null>(null);

  protected readonly src = computed(() => {
    const original = this.original();
    const rendered = this.rendered();
    return this.artwork() && rendered?.from === original ? rendered.url : original;
  });

  constructor() {
    const resize = new ResizeObserver(() => {
      const w = this.el.clientWidth;
      const h = this.el.clientHeight;
      const box = this.box();
      if (w > 0 && h > 0 && (box?.w !== w || box?.h !== h)) this.box.set({ w, h });
    });
    const intersect = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) {
        this.visible.set(true);
        intersect.disconnect();
      }
    });
    resize.observe(this.el);
    intersect.observe(this.el);
    inject(DestroyRef).onDestroy(() => {
      resize.disconnect();
      intersect.disconnect();
    });

    effect((onCleanup) => {
      const box = this.box();
      if (!this.artwork() || !this.visible() || !box) return;
      const from = this.original();
      const fit: Fit = getComputedStyle(this.el).objectFit === 'cover' ? 'cover' : 'contain';
      let stale = false;
      onCleanup(() => (stale = true));
      this.renderer
        .render(from, box.w, box.h, fit)
        .then((url) => {
          if (!stale) this.rendered.set({ from, url });
        })
        .catch(() => {
          /* keep the original artwork */
        });
    });
  }
}
