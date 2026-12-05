import { Component, computed, input, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { BAG_ITEMS, BAG_POCKETS, BagPocket } from '../../core/models/bag-item.model';
import {
  ITEM_PRESETS,
  ItemPreset,
  ItemRules,
  presetBag,
  presetForBag,
  sanitizeItemRules,
} from '../../core/models/item-rules.model';
import { ItemIconComponent } from '../item-icon/item-icon.component';

/**
 * Item rules for a battle: the player's bag (preset or custom steppers), the
 * opponent's bag (none / random / custom) and the per-battle use limit.
 * Used by the Custom Battle screen; reusable for the multiplayer lobby and
 * run challenges (phase B).
 */
@Component({
  selector: 'app-item-rules',
  standalone: true,
  imports: [TranslatePipe, ItemIconComponent],
  templateUrl: './item-rules.component.html',
  styleUrl: './item-rules.component.scss',
})
export class ItemRulesComponent {
  readonly rules = input.required<ItemRules>();
  readonly rulesChange = output<ItemRules>();

  readonly presets = ITEM_PRESETS;
  readonly allItems = BAG_ITEMS;
  readonly pockets = BAG_POCKETS;

  /** The player preset matching the current bag ("custom" when it matches none). */
  readonly playerPreset = computed<ItemPreset>(() =>
    presetForBag(this.rules().player.enabled, this.rules().player.bag),
  );

  /** The opponent's custom bag ({} unless the opponent mode is custom). */
  readonly oppCustomBag = computed<Record<string, number>>(() => {
    const opp = this.rules().opponent;
    return opp.mode === 'custom' ? opp.bag : {};
  });

  /** The opponent's random spec (null unless the opponent mode is random). */
  readonly oppRandom = computed(() => {
    const opp = this.rules().opponent;
    return opp.mode === 'random' ? opp : null;
  });

  playerCount(itemId: string): number {
    return this.rules().player.bag[itemId] ?? 0;
  }

  oppCustomCount(itemId: string): number {
    return this.oppCustomBag()[itemId] ?? 0;
  }

  hasPocket(pocket: BagPocket): boolean {
    return this.oppRandom()?.pockets.includes(pocket) ?? false;
  }

  private emit(rules: ItemRules): void {
    this.rulesChange.emit(sanitizeItemRules(rules));
  }

  setPlayerPreset(preset: ItemPreset): void {
    const bag = presetBag(preset);
    this.emit({
      ...this.rules(),
      player: { enabled: preset !== 'none', bag: bag ?? { ...this.rules().player.bag } },
    });
  }

  stepPlayerItem(itemId: string, delta: number): void {
    const bag = { ...this.rules().player.bag };
    const next = Math.max(0, Math.min(99, (bag[itemId] ?? 0) + delta));
    if (next > 0) bag[itemId] = next;
    else delete bag[itemId];
    this.emit({ ...this.rules(), player: { enabled: true, bag } });
  }

  setOpponentMode(mode: 'none' | 'random' | 'custom'): void {
    const r = this.rules();
    let opponent: ItemRules['opponent'];
    if (mode === 'none') opponent = { mode: 'none' };
    else if (mode === 'random')
      opponent = r.opponent.mode === 'random' ? r.opponent : { mode: 'random', count: 5, pockets: [...BAG_POCKETS] };
    else opponent = r.opponent.mode === 'custom' ? r.opponent : { mode: 'custom', bag: { ...presetBag('standard')! } };
    this.emit({ ...r, opponent });
  }

  stepOpponentCount(delta: number): void {
    const opp = this.rules().opponent;
    if (opp.mode !== 'random') return;
    const count = Math.max(0, Math.min(99, opp.count + delta));
    this.emit({ ...this.rules(), opponent: { ...opp, count } });
  }

  togglePocket(pocket: BagPocket): void {
    const opp = this.rules().opponent;
    if (opp.mode !== 'random') return;
    const pockets = opp.pockets.includes(pocket)
      ? opp.pockets.filter((p) => p !== pocket)
      : [...opp.pockets, pocket];
    this.emit({ ...this.rules(), opponent: { ...opp, pockets } });
  }

  stepOpponentItem(itemId: string, delta: number): void {
    const opp = this.rules().opponent;
    if (opp.mode !== 'custom') return;
    const bag = { ...opp.bag };
    const next = Math.max(0, Math.min(99, (bag[itemId] ?? 0) + delta));
    if (next > 0) bag[itemId] = next;
    else delete bag[itemId];
    this.emit({ ...this.rules(), opponent: { mode: 'custom', bag } });
  }

  stepMaxUses(delta: number): void {
    const maxUsesPerBattle = Math.max(0, Math.min(99, this.rules().maxUsesPerBattle + delta));
    this.emit({ ...this.rules(), maxUsesPerBattle });
  }
}
