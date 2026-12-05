import { Component, computed, input } from '@angular/core';
import { heldItem, itemIconStyle } from '../../core/models/item.model';
import { bagItem, bagItemIconPath } from '../../core/models/bag-item.model';

/**
 * An item's icon: a held item from the Showdown item sheet (24 × 24), or a
 * bag item's own SVG (sized by `size`). Nothing for no / unknown item.
 */
@Component({
  selector: 'app-item-icon',
  standalone: true,
  template: `@if (item(); as it) {
      <span class="item-icon" [style]="style()" [title]="it.name" role="img" [attr.aria-label]="it.name"></span>
    } @else if (bagIcon(); as src) {
      <img class="bag-icon" [src]="src" alt="" [width]="size()" [height]="size()" />
    }`,
  styles: `
    :host {
      display: inline-flex;
      vertical-align: middle;
    }
    .item-icon {
      display: inline-block;
      width: 24px;
      height: 24px;
      image-rendering: pixelated;
      background-repeat: no-repeat;
    }
  `
})
export class ItemIconComponent {
  readonly itemId = input<string | null | undefined>(null);
  /** Edge length of a bag item icon in px (held item icons are always 24). */
  readonly size = input(24);
  readonly item = computed(() => heldItem(this.itemId()));
  readonly style = computed(() => itemIconStyle(this.item()));
  readonly bagIcon = computed(() => {
    const it = bagItem(this.itemId());
    return it ? bagItemIconPath(it.id) : null;
  });
}
