import { Component, ElementRef, OnInit, ViewChild, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { IonContent, IonButton } from '@ionic/angular/standalone';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { frontSpritePath } from '../../core/models/pokemon.model';
import { ReplayStoreService } from '../../core/services/replay-store.service';
import { ReplayFileError } from '../../core/replay/replay-file';
import type { ReplayIndexEntry, SavedReplay } from '../../core/replay/replay.model';

/**
 * The replay list (concept `docs/replay-concept.md`, section 7.2): one card
 * per saved replay, newest first, with play, rename, export and delete; the
 * header imports a `.crply` file, the footer counts the replays and their
 * total size. Filters, search and pins are phase 3.
 */
@Component({
  selector: 'app-replays',
  standalone: true,
  imports: [IonContent, IonButton, TranslatePipe],
  templateUrl: './replays.page.html',
  styleUrl: './replays.page.scss',
})
export class ReplaysPage implements OnInit {
  private readonly router = inject(Router);
  private readonly store = inject(ReplayStoreService);
  private readonly translate = inject(TranslateService);

  readonly entries = signal<ReplayIndexEntry[]>([]);
  /** The total size of the stored replays, in bytes. */
  readonly totalBytes = signal(0);
  /** The card whose rename input is open. */
  readonly renaming = signal<ReplayIndexEntry | null>(null);
  /** The card whose delete confirmation is open. */
  readonly deleting = signal<ReplayIndexEntry | null>(null);
  /** A status line under the header (an import's result). */
  readonly notice = signal('');
  /** An imported replay whose id already exists: replace it or save a copy. */
  readonly duplicate = signal<SavedReplay | null>(null);

  @ViewChild('importInput', { static: true }) importInput!: ElementRef<HTMLInputElement>;

  readonly spritePath = frontSpritePath;

  ngOnInit(): void {
    void this.refresh();
  }

  async refresh(): Promise<void> {
    const entries = await this.store.list();
    this.entries.set(entries);
    this.totalBytes.set(entries.reduce((sum, e) => sum + (e.summary.bytes ?? 0), 0));
  }

  /** Play a replay: the battle page in replay mode. */
  play(entry: ReplayIndexEntry): void {
    if (this.renaming() || this.deleting()) return;
    void this.router.navigateByUrl(`/replays/${entry.id}`);
  }

  /** The header's back button: the start screen's main menu. */
  toStart(): void {
    void this.router.navigateByUrl('/start');
  }

  /** The mode label's i18n key (the multiplayer modes carry a dash). */
  modeKey(entry: ReplayIndexEntry): string {
    const keys: Record<string, string> = {
      'pvp-1v1': 'pvp1v1',
      'pvp-2v2': 'pvp2v2',
      'coop-run': 'coopRun',
      'elite-four': 'eliteFour',
      'masters-eight': 'mastersEight',
    };
    return `replay.mode.${keys[entry.header.mode] ?? entry.header.mode}`;
  }

  /** The outcome badge's key (null = ended by a disconnect). */
  outcomeKey(entry: ReplayIndexEntry): string {
    return entry.summary.outcome === 'win'
      ? 'replay.outcome.win'
      : entry.summary.outcome === 'loss'
        ? 'replay.outcome.loss'
        : 'replay.outcome.aborted';
  }

  /** The recording date in the device's locale. */
  dateLabel(entry: ReplayIndexEntry): string {
    const date = new Date(entry.createdAt);
    return Number.isNaN(date.getTime()) ? entry.createdAt : date.toLocaleString();
  }

  /** Megabytes with one decimal (or kilobytes for very small sums). */
  sizeLabel(): string {
    const bytes = this.totalBytes();
    if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  }

  // --- card actions -------------------------------------------------------

  startRename(entry: ReplayIndexEntry, event: Event): void {
    event.stopPropagation();
    this.renaming.set(entry);
    this.deleting.set(null);
  }

  /** Save the open rename input. */
  async commitRename(name: string): Promise<void> {
    const entry = this.renaming();
    this.renaming.set(null);
    const trimmed = name.trim();
    if (!entry || !trimmed || trimmed === entry.name) return;
    await this.store.rename(entry.id, trimmed);
    await this.refresh();
  }

  startDelete(entry: ReplayIndexEntry, event: Event): void {
    event.stopPropagation();
    this.deleting.set(entry);
    this.renaming.set(null);
  }

  async confirmDelete(): Promise<void> {
    const entry = this.deleting();
    this.deleting.set(null);
    if (!entry) return;
    await this.store.remove(entry.id);
    await this.refresh();
  }

  cancelCardState(): void {
    this.renaming.set(null);
    this.deleting.set(null);
  }

  async export(entry: ReplayIndexEntry, event: Event): Promise<void> {
    event.stopPropagation();
    await this.store.export(entry.id);
  }

  // --- import -------------------------------------------------------------

  /** The header's "Importieren": open the file picker. */
  openImport(): void {
    this.importInput.nativeElement.click();
  }

  /** Read the picked `.crply` file into the store. */
  async importFile(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = ''; // allow picking the same file again
    if (!file) return;
    try {
      const { replay, duplicate } = await this.store.import(await file.text());
      if (duplicate) {
        this.duplicate.set(replay);
        return;
      }
      this.notice.set(this.translate.instant('replay.import.done', { name: replay.name }));
      await this.refresh();
    } catch (error) {
      const key =
        error instanceof ReplayFileError && error.kind === 'newer'
          ? 'replay.import.newer'
          : 'replay.import.invalid';
      this.notice.set(this.translate.instant(key));
    }
  }

  /** "Ersetzen": the stored replay with the same id is overwritten. */
  async replaceDuplicate(): Promise<void> {
    const replay = this.duplicate();
    this.duplicate.set(null);
    if (!replay) return;
    await this.store.save(replay);
    this.notice.set(this.translate.instant('replay.import.done', { name: replay.name }));
    await this.refresh();
  }

  /** "Als Kopie": the import is stored under a fresh id. */
  async saveDuplicateCopy(): Promise<void> {
    const replay = this.duplicate();
    this.duplicate.set(null);
    if (!replay) return;
    const copy = await this.store.saveCopy(replay);
    this.notice.set(this.translate.instant('replay.import.done', { name: copy.name }));
    await this.refresh();
  }

  dismissDuplicate(): void {
    this.duplicate.set(null);
  }
}
