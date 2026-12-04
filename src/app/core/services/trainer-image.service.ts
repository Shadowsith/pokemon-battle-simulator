import { Injectable, inject, signal } from '@angular/core';
import { trainerArtworkPath, trainerAvatarPath } from '../models/trainer.model';
import { SettingsService } from './settings.service';

const ARTWORK_MANIFEST_URL = 'assets/trainers/artwork/index.json';

/**
 * Resolves the image shown for a trainer id: the anime artwork when the
 * setting is on and that trainer already has one (artwork is generated over
 * time, see scripts/trainer-artwork/generate-trainer-artwork.mjs), otherwise the pixel sprite.
 * Reads signals, so templates and computeds update when the setting flips.
 */
@Injectable({ providedIn: 'root' })
export class TrainerImageService {
  private readonly settings = inject(SettingsService);
  private readonly artworkIds = signal<ReadonlySet<string>>(new Set());

  constructor() {
    fetch(ARTWORK_MANIFEST_URL)
      .then((r) => (r.ok ? r.json() : null))
      .then((list: unknown) => {
        if (Array.isArray(list)) this.artworkIds.set(new Set(list as string[]));
      })
      .catch(() => {
        /* no artwork yet - sprites only */
      });
  }

  /** Whether `path(id)` currently resolves to the artwork, not the sprite. */
  showsArtwork(id: string): boolean {
    return this.settings.trainerArtwork() && this.artworkIds().has(id);
  }

  path(id: string): string {
    return this.showsArtwork(id) ? trainerArtworkPath(id) : trainerAvatarPath(id);
  }
}
