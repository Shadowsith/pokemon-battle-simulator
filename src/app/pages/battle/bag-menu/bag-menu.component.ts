import { Component, computed, input, output, signal } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { IonButton, IonIcon } from '@ionic/angular/standalone';
import { BAG_POCKETS, BagPocket } from '../../../core/models/bag-item.model';
import { Bag } from '../../../core/battle/bag';
import { ItemOffer } from '../../../core/battle/engine/controller';
import { ItemIconComponent } from '../../../shared/item-icon/item-icon.component';

/** The battle menu's bag view: pocket tabs and the items held in the chosen pocket. */
@Component({
  selector: 'app-bag-menu',
  standalone: true,
  imports: [IonButton, IonIcon, ItemIconComponent, TranslatePipe],
  templateUrl: './bag-menu.component.html',
  styleUrl: './bag-menu.component.scss',
})
export class BagMenuComponent {
  readonly bag = input.required<Bag>();
  /** The item offers of the open request; items without a valid target are greyed out. */
  readonly offers = input<ItemOffer[]>([]);
  readonly disabled = input(false);
  readonly pick = output<string>();
  readonly back = output<void>();

  readonly pockets = BAG_POCKETS;
  private readonly chosen = signal<BagPocket | null>(null);

  /** The chosen pocket, else the first one holding anything. */
  readonly pocket = computed<BagPocket>(
    () => this.chosen() ?? BAG_POCKETS.find((p) => this.bag().pocket(p).length) ?? 'hp',
  );
  readonly entries = computed(() => this.bag().pocket(this.pocket()));

  choose(pocket: BagPocket): void {
    this.chosen.set(pocket);
  }

  pocketCount(pocket: BagPocket): number {
    return this.bag().pocket(pocket).reduce((n, e) => n + e.count, 0);
  }

  /** Whether the item can be used on something right now (else greyed out). */
  hasTargets(itemId: string): boolean {
    return this.offers().some((o) => o.itemId === itemId && o.targets.length > 0);
  }
}
