import { Injectable, inject } from '@angular/core';
import {
  abilityDescFor,
  abilityNameFor,
  abilityNameVariants,
  itemDescFor,
  itemNameFor,
  moveNameFor,
  moveNameVariants,
  speciesNameFor,
  speciesNameVariants,
} from '../models/game-names';
import { LanguageService } from './language.service';

/**
 * Language-aware names for game content (Pokémon species, moves, held items).
 * Every method reads the active UI language signal, so template bindings that
 * call these re-render when the language changes. German remains the canonical
 * stored form (saved teams, export files); these lookups only localize display.
 */
@Injectable({ providedIn: 'root' })
export class GameNameService {
  private readonly lang = inject(LanguageService);

  /** Display name of a species by national dex number. */
  species(num: number, fallback?: string): string {
    return speciesNameFor(num, this.lang.current(), fallback);
  }

  /** Display name of a move by canonical @pkmn/sim id. */
  move(showdownId: string, fallback?: string): string {
    return moveNameFor(showdownId, this.lang.current(), fallback);
  }

  /** Display name of a held item by id. */
  item(id: string): string {
    return itemNameFor(id, this.lang.current());
  }

  /** One-line display description of a held item by id. */
  itemDesc(id: string): string {
    return itemDescFor(id, this.lang.current());
  }

  /** Both language variants of a species name (for search boxes). */
  speciesVariants(num: number, fallback?: string): [string, string] {
    return speciesNameVariants(num, fallback);
  }

  /** Both language variants of a move name (for search boxes). */
  moveVariants(showdownId: string, fallback?: string): [string, string] {
    return moveNameVariants(showdownId, fallback);
  }

  /** Display name of an ability by @pkmn/sim id. */
  ability(id: string, fallback?: string): string {
    return abilityNameFor(id, this.lang.current(), fallback);
  }

  /** One-line display description of an ability by id. */
  abilityDesc(id: string): string {
    return abilityDescFor(id, this.lang.current());
  }

  /** Both language variants of an ability name (for search boxes). */
  abilityVariants(id: string, fallback?: string): [string, string] {
    return abilityNameVariants(id, fallback);
  }
}
