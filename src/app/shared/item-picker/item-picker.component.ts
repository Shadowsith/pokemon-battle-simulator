import { Component, computed, inject, input, output, signal } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { HeldItem, ITEM_CATEGORIES, ITEMS, ItemCategory } from '../../core/models/item.model';
import { GameNameService } from '../../core/services/game-name.service';
import { ItemIconComponent } from '../item-icon/item-icon.component';

/**
 * Bottom-sheet picker for a Pokémon's held item: category tabs, search, icon +
 * name + one-line effect in the active UI language, and "— No item". Emits the
 * chosen id (null to clear) or `closed` when dismissed.
 */
@Component({
  selector: 'app-item-picker',
  standalone: true,
  imports: [ItemIconComponent, TranslatePipe],
  templateUrl: './item-picker.component.html',
  styleUrl: './item-picker.component.scss',
})
export class ItemPickerComponent {
  private readonly gn = inject(GameNameService);

  /** The item currently held, highlighted in the list. */
  readonly current = input<string | null | undefined>(null);
  readonly picked = output<string | null>();
  readonly closed = output<void>();

  readonly categories = ITEM_CATEGORIES;
  readonly category = signal<ItemCategory | 'all'>('all');
  readonly search = signal('');

  readonly items = computed<HeldItem[]>(() => {
    const q = this.search().trim().toLowerCase();
    const cat = this.category();
    // Render name + description in the active UI language (search covers both).
    const list = ITEMS.map((i) => ({
      ...i,
      name: this.gn.item(i.id),
      desc: this.gn.itemDesc(i.id),
    }));
    return list.filter(
      (i) =>
        (cat === 'all' || i.category === cat) &&
        (!q ||
          i.name.toLowerCase().includes(q) ||
          i.desc.toLowerCase().includes(q) ||
          (ITEMS.find((x) => x.id === i.id)?.name.toLowerCase().includes(q) ?? false)),
    );
  });

  pick(id: string | null): void {
    this.picked.emit(id);
  }

  close(): void {
    this.closed.emit();
  }
}
