import { Injectable, inject } from '@angular/core';
import { Capacitor } from '@capacitor/core';
import { IdbStore } from '../storage/idb-store';
import { TeamFileService } from './team-file.service';
import { SavedReplay, ReplayIndexEntry } from '../replay/replay.model';
import { parseReplayFile, replayFileName, toReplayFile } from '../replay/replay-file';
import { replayMigrator } from '../replay/replay-migrations';

/**
 * Keeps saved replays in IndexedDB (replays are too large for localStorage),
 * in two object stores of the `pkmn-clash` database:
 *
 * - `replayIndex` — the small record the list shows (key `id`),
 * - `replayEvents` — the event stream, loaded only when the replay is played
 *   or exported (key `id`).
 *
 * On the web, the first save asks the browser to persist its storage, so the
 * replays are not evicted under storage pressure.
 */
@Injectable({ providedIn: 'root' })
export class ReplayStoreService {
  /** The IndexedDB database both stores live in. */
  private static readonly DB_NAME = 'pkmn-clash';
  private static readonly DB_VERSION = 1;
  private static readonly INDEX_STORE = 'replayIndex';
  private static readonly EVENTS_STORE = 'replayEvents';

  private readonly files = inject(TeamFileService);

  private readonly index = IdbStore.open<ReplayIndexEntry>(
    ReplayStoreService.DB_NAME,
    ReplayStoreService.DB_VERSION,
    [ReplayStoreService.INDEX_STORE, ReplayStoreService.EVENTS_STORE],
    ReplayStoreService.INDEX_STORE,
  );
  private readonly events = IdbStore.open<{ id: string; events: SavedReplay['events'] }>(
    ReplayStoreService.DB_NAME,
    ReplayStoreService.DB_VERSION,
    [ReplayStoreService.INDEX_STORE, ReplayStoreService.EVENTS_STORE],
    ReplayStoreService.EVENTS_STORE,
  );

  private persisted = false;

  /** Every saved replay, newest first. */
  async list(): Promise<ReplayIndexEntry[]> {
    const all = await this.index.getAll();
    return all.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  /** Store a finished recording (split across the two stores). */
  async save(replay: SavedReplay): Promise<void> {
    await this.persistOnce();
    const entry: ReplayIndexEntry = {
      id: replay.id,
      name: replay.name,
      createdAt: replay.createdAt,
      header: replay.header,
      summary: replay.summary,
      app: replay.app,
    };
    await Promise.all([
      this.index.put(replay.id, entry),
      this.events.put(replay.id, { id: replay.id, events: replay.events }),
    ]);
  }

  /** One full replay by id, migrated to the current shape; null when unknown. */
  async load(id: string): Promise<SavedReplay | null> {
    const [entry, events] = await Promise.all([this.index.get(id), this.events.get(id)]);
    if (!entry || !events) return null;
    return replayMigrator.migrate(
      {
        id: entry.id,
        name: entry.name,
        createdAt: entry.createdAt,
        app: entry.app,
        header: entry.header,
        events: events.events,
        summary: entry.summary,
      },
      1,
    );
  }

  /** Rename a saved replay (its exported file name follows at export time). */
  async rename(id: string, name: string): Promise<void> {
    const entry = await this.index.get(id);
    if (!entry) return;
    await this.index.put(id, { ...entry, name });
  }

  /** Delete a saved replay. */
  async remove(id: string): Promise<void> {
    await Promise.all([this.index.delete(id), this.events.delete(id)]);
  }

  /** True when a replay with this id is already stored (import: "Ersetzen / Als Kopie"). */
  async exists(id: string): Promise<boolean> {
    return (await this.index.get(id)) !== null;
  }

  /**
   * Imports a `.crply` file (already as text). A valid file whose id is not
   * stored yet is saved and returned; a duplicate is returned unsaved, so the
   * caller can offer "Ersetzen" / "Als Kopie" (a copy gets a fresh id here).
   * @throws {ReplayFileError} when the file is not a readable replay.
   */
  async import(text: string): Promise<{ replay: SavedReplay; duplicate: boolean }> {
    const replay = parseReplayFile(text);
    const duplicate = await this.exists(replay.id);
    if (!duplicate) await this.save(replay);
    return { replay, duplicate };
  }

  /** Saves a duplicate under a fresh id ("Als Kopie"). */
  async saveCopy(replay: SavedReplay): Promise<SavedReplay> {
    const copy: SavedReplay = { ...replay, id: crypto.randomUUID() };
    await this.save(copy);
    return copy;
  }

  /** Exports a stored replay as a `.crply` file (browser download / native share sheet). */
  async export(id: string): Promise<void> {
    const replay = await this.load(id);
    if (!replay) return;
    await this.files.save(replayFileName(replay.name), toReplayFile(replay), 'replay.shareTitle');
  }

  /** Ask the browser to keep the stored data (once, on the first save). */
  private async persistOnce(): Promise<void> {
    if (this.persisted) return;
    this.persisted = true;
    if (Capacitor.getPlatform() === 'web') {
      try {
        await navigator.storage?.persist?.();
      } catch {
        /* not supported - IndexedDB still works */
      }
    }
  }
}
