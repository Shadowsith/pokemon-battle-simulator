import {
  Component,
  ElementRef,
  OnDestroy,
  ViewChild,
  computed,
  effect,
  inject,
  signal,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonButton, IonContent, IonIcon } from '@ionic/angular/standalone';
import { TranslatePipe } from '@ngx-translate/core';
import '../../shared/icons';
import { AbilitySelectComponent } from '../../shared/ability-select/ability-select.component';
import { ItemIconComponent } from '../../shared/item-icon/item-icon.component';
import { ItemPickerComponent } from '../../shared/item-picker/item-picker.component';
import { NatureSelectComponent } from '../../shared/nature-select/nature-select.component';
import { heldItem } from '../../core/models/item.model';
import type { NatureId } from '../../core/models/nature.model';
import { AbilityId, defaultAbility, speciesAbilities } from '../../core/models/ability.model';
import { frontSpritePath, typeColor } from '../../core/models/pokemon.model';
import {
  ImportedTeam,
  MAX_TEAM_SIZE,
  MOVES_PER_POKEMON,
  MoveInfo,
  SavedTeam,
  SpeciesInfo,
} from '../../core/models/team.model';
import {
  buildExportFile,
  exportFileName,
  parseImportFileChecked,
} from '../../core/models/team-transfer.model';
import { DexDataService } from '../../core/services/dex-data.service';
import { GameNameService } from '../../core/services/game-name.service';
import { LanguageService } from '../../core/services/language.service';
import { RandomTeamService } from '../../core/services/random-team.service';
import { TeamFileService } from '../../core/services/team-file.service';
import { TeamLegalityService } from '../../core/services/team-legality.service';
import { TeamService } from '../../core/services/team.service';

type Picker = { kind: 'species' } | { kind: 'move'; pokeIndex: number; slot: number };

/** How a team from an import file clashes with / lands among the saved teams. */
type ImportChoice = 'new' | 'replace' | 'skip';
interface ImportRow {
  team: ImportedTeam;
  /** Existing team with the same name, if any. */
  conflictId: string | null;
  choice: ImportChoice;
  /** German strict-validation reasons the team cannot go online (empty = legal). */
  problems: string[];
}

@Component({
  selector: 'app-teams',
  standalone: true,
  imports: [
    IonContent,
    IonButton,
    IonIcon,
    RouterLink,
    TranslatePipe,
    ItemIconComponent,
    ItemPickerComponent,
    NatureSelectComponent,
    AbilitySelectComponent,
  ],
  templateUrl: './teams.page.html',
  styleUrl: './teams.page.scss',
})
export class TeamsPage implements OnDestroy {
  @ViewChild('importInput') importInputRef?: ElementRef<HTMLInputElement>;

  private readonly dex = inject(DexDataService);
  private readonly teamFile = inject(TeamFileService);
  private readonly legality = inject(TeamLegalityService);
  private readonly lang = inject(LanguageService);
  private readonly gn = inject(GameNameService);
  readonly teamService = inject(TeamService);
  readonly randomTeam = inject(RandomTeamService);

  readonly maxTeam = MAX_TEAM_SIZE;
  readonly slotIndexes = Array.from({ length: MAX_TEAM_SIZE }, (_, i) => i);
  readonly moveSlots = Array.from({ length: MOVES_PER_POKEMON }, (_, i) => i);

  readonly species = signal<SpeciesInfo[]>([]);
  readonly movesById = signal<Record<string, MoveInfo>>({});

  readonly editingId = signal<string | null>(null);
  readonly editingTeam = computed(() => {
    const id = this.editingId();
    return id ? this.teamService.team(id) : null;
  });

  readonly picker = signal<Picker | null>(null);
  /** Team slot whose held item is being chosen, or null. */
  readonly itemPickerIndex = signal<number | null>(null);
  readonly heldItem = heldItem;
  readonly search = signal('');
  private readonly legalMoveIds = signal<string[]>([]);

  /** Drag-to-reorder state for the team-edit grid. */
  readonly dragIndex = signal<number | null>(null);
  readonly dragOverIndex = signal<number | null>(null);

  readonly spritePath = frontSpritePath;
  readonly typeColor = typeColor;

  readonly filteredSpecies = computed(() => {
    const q = this.search().trim().toLowerCase();
    // Render the species name in the active UI language (search covers both languages).
    const list = this.species().map((s) => ({ ...s, name: this.gn.species(s.num, s.name) }));
    if (!q) return list;
    return list.filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        this.gn.speciesVariants(s.num).some((n) => n.toLowerCase().includes(q)) ||
        String(s.num) === q,
    );
  });

  readonly moveOptions = computed(() => {
    const byId = this.movesById();
    const q = this.search().trim().toLowerCase();
    return this.legalMoveIds()
      .map((id) => ({ id, info: byId[id] }))
      .filter((m): m is { id: string; info: MoveInfo } => !!m.info)
      .map((m) => ({ ...m, info: { ...m.info, name: this.gn.move(m.id, m.info.name) } }))
      .filter(
        (m) =>
          !q ||
          m.info.name.toLowerCase().includes(q) ||
          this.gn.moveVariants(m.id).some((n) => n.toLowerCase().includes(q)),
      )
      .sort((a, b) => a.info.name.localeCompare(b.info.name));
  });

  /** Export selection mode on the team list: which team ids are ticked. */
  readonly exportSelecting = signal(false);
  readonly exportSelected = signal<ReadonlySet<string>>(new Set());
  readonly allExportSelected = computed(
    () =>
      this.teamService.teams().length > 0 &&
      this.exportSelected().size === this.teamService.teams().length,
  );

  /** Teams read from an import file, shown in the import dialog; null when closed. */
  readonly importRows = signal<ImportRow[] | null>(null);
  readonly importCount = computed(
    () => (this.importRows() ?? []).filter((r) => r.choice !== 'skip').length,
  );
  readonly allImportSelected = computed(() => {
    const rows = this.importRows() ?? [];
    return rows.length > 0 && rows.every((r) => r.choice !== 'skip');
  });

  /**
   * Strict online-legality problems per saved team (id → German reasons;
   * no entry = legal). Kept next to the list (W4-B): local play stays
   * possible, the marker only says the team cannot go online.
   */
  readonly illegal = signal<ReadonlyMap<string, string[]>>(new Map());
  /** Counts legality runs so a stale async result cannot overwrite a newer one. */
  private legalityRun = 0;

  /** Short confirmation under the toolbar ("3 Teams importiert"). */
  readonly notice = signal<string | null>(null);
  private noticeTimer: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    this.dex.species().then((s) => this.species.set(s));
    this.dex.moves().then((m) => this.movesById.set(m));
    // (Re)check the saved teams whenever the list changes.
    effect(() => {
      this.teamService.teams();
      void this.refreshLegality();
    });
  }

  /** Runs the strict validator over every saved team (W4-B). */
  private async refreshLegality(): Promise<void> {
    const run = ++this.legalityRun;
    const teams = this.teamService.teams();
    const checked = await Promise.all(
      teams.map(
        async (t) =>
          [t.id, (await this.legality.problems(t.pokemon)).map((p) => p.reason)] as const,
      ),
    );
    if (run !== this.legalityRun) return;
    // A legal team gets no entry at all: the list marks every entry it finds.
    this.illegal.set(new Map(checked.filter(([, reasons]) => reasons.length > 0)));
  }

  ngOnDestroy(): void {
    if (this.noticeTimer) clearTimeout(this.noticeTimer);
    this.discardEditedIfEmpty();
  }

  // --- team list ---------------------------------------------------

  newTeam(): void {
    this.editingId.set(this.teamService.createTeam());
  }

  editTeam(id: string): void {
    this.picker.set(null);
    if (this.editingId() !== id) this.discardEditedIfEmpty();
    this.editingId.set(id);
  }

  backToList(): void {
    this.picker.set(null);
    this.discardEditedIfEmpty();
    this.editingId.set(null);
  }

  /** Leaving the editor: a team without Pokémon is not kept. */
  private discardEditedIfEmpty(): void {
    const id = this.editingId();
    if (id) this.teamService.discardIfEmpty(id);
  }

  useTeam(id: string): void {
    this.teamService.setActive(id);
  }

  duplicateTeam(id: string): void {
    this.teamService.duplicateTeam(id);
  }

  deleteTeam(id: string): void {
    const name = this.teamService.team(id)?.name ?? '';
    if (confirm(this.lang.t('teams.deleteConfirm', { name }))) this.teamService.deleteTeam(id);
  }

  renameEditing(name: string): void {
    const id = this.editingId();
    if (id) this.teamService.renameTeam(id, name);
  }

  clearEditing(): void {
    const id = this.editingId();
    if (id) this.teamService.clearTeam(id);
  }

  // --- export ------------------------------------------------------

  startExportSelect(): void {
    this.exportSelected.set(new Set());
    this.exportSelecting.set(true);
  }

  cancelExportSelect(): void {
    this.exportSelecting.set(false);
  }

  toggleExport(id: string): void {
    this.exportSelected.update((sel) => {
      const next = new Set(sel);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  }

  toggleAllExport(): void {
    this.exportSelected.set(
      this.allExportSelected() ? new Set() : new Set(this.teamService.teams().map((t) => t.id)),
    );
  }

  async exportSelectedTeams(): Promise<void> {
    const sel = this.exportSelected();
    const teams = this.teamService.teams().filter((t) => sel.has(t.id));
    if (!teams.length) return;
    await this.saveTeams(teams);
    this.exportSelecting.set(false);
  }

  async exportOne(id: string): Promise<void> {
    const team = this.teamService.team(id);
    if (team) await this.saveTeams([team]);
  }

  private async saveTeams(teams: SavedTeam[]): Promise<void> {
    try {
      await this.teamFile.save(
        exportFileName(teams),
        JSON.stringify(buildExportFile(teams), null, 2),
      );
    } catch {
      alert(this.lang.t('teams.exportFailed'));
    }
  }

  // --- import ------------------------------------------------------

  pickImportFile(): void {
    this.importInputRef?.nativeElement.click();
  }

  async onImportFile(ev: Event): Promise<void> {
    const input = ev.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = ''; // allow picking the same file again
    if (!file) return;

    let text: string;
    try {
      text = await this.teamFile.read(file);
    } catch {
      alert(this.lang.t('teams.readFailed'));
      return;
    }
    const { teams, error, problems } = await parseImportFileChecked(
      text,
      await this.legality.dexSource(),
    );
    if (error) {
      alert(this.translateTransferError(error));
      return;
    }
    this.importRows.set(
      teams.map((team, i) => {
        const conflictId = this.teamService.findByName(team.name)?.id ?? null;
        return { team, conflictId, choice: 'new' as const, problems: problems[i].map((p) => p.reason) };
      }),
    );
  }

  setImportChoice(index: number, choice: ImportChoice): void {
    this.importRows.update(
      (rows) => rows?.map((r, i) => (i === index ? { ...r, choice } : r)) ?? null,
    );
  }

  /** Checkbox on a row: include (as copy) or skip. */
  toggleImportRow(index: number): void {
    const row = this.importRows()?.[index];
    if (row) this.setImportChoice(index, row.choice === 'skip' ? 'new' : 'skip');
  }

  toggleAllImport(): void {
    const all = this.allImportSelected();
    this.importRows.update(
      (rows) =>
        rows?.map((r) => ({
          ...r,
          choice: all ? ('skip' as const) : r.choice === 'skip' ? ('new' as const) : r.choice,
        })) ?? null,
    );
  }

  closeImport(): void {
    this.importRows.set(null);
  }

  confirmImport(): void {
    const rows = this.importRows() ?? [];
    const count = this.teamService.importTeams(
      rows
        .filter((r) => r.choice !== 'skip')
        .map((r) =>
          r.choice === 'replace' && r.conflictId
            ? { team: r.team, mode: 'replace' as const, replaceId: r.conflictId }
            : { team: r.team, mode: 'new' as const },
        ),
    );
    this.importRows.set(null);
    this.showNotice(
      this.lang.t(count === 1 ? 'teams.importedOne' : 'teams.importedMany', { count }),
    );
  }

  private showNotice(text: string): void {
    if (this.noticeTimer) clearTimeout(this.noticeTimer);
    this.notice.set(text);
    this.noticeTimer = setTimeout(() => this.notice.set(null), 3500);
  }

  // --- editing one team's Pokémon --------------------------------

  private tid(): string {
    return this.editingId() ?? '';
  }

  openSpeciesPicker(): void {
    if (this.teamService.isFull(this.tid())) return;
    this.search.set('');
    this.picker.set({ kind: 'species' });
  }

  openMovePicker(pokeIndex: number, slot: number): void {
    this.search.set('');
    this.legalMoveIds.set([]);
    this.picker.set({ kind: 'move', pokeIndex, slot });
    const speciesId = this.editingTeam()?.pokemon[pokeIndex]?.speciesId;
    if (speciesId) this.dex.legalMoves(speciesId).then((ids) => this.legalMoveIds.set(ids));
  }

  closePicker(): void {
    this.picker.set(null);
  }

  pickSpecies(s: SpeciesInfo): void {
    this.teamService.addPokemon(this.tid(), s);
    this.closePicker();
  }

  pickMove(moveId: string | null): void {
    const p = this.picker();
    if (p?.kind !== 'move') return;
    this.teamService.setMove(this.tid(), p.pokeIndex, p.slot, moveId);
    this.closePicker();
  }

  openItemPicker(index: number): void {
    this.itemPickerIndex.set(index);
  }

  pickItem(itemId: string | null): void {
    const index = this.itemPickerIndex();
    if (index !== null) this.teamService.setItem(this.tid(), index, itemId);
    this.itemPickerIndex.set(null);
  }

  /** Set the Pokémon's nature (the neutral default when cleared). */
  setNature(index: number, nature: NatureId): void {
    this.teamService.setNature(this.tid(), index, nature);
  }

  /** Set the Pokémon's ability (the slot-1 default when cleared). */
  setAbility(index: number, ability: AbilityId): void {
    this.teamService.setAbility(this.tid(), index, ability);
  }

  /** True when the species has more than one selectable ability (then the picker is shown). */
  hasAbilityChoice(mon: { speciesId: string }): boolean {
    return speciesAbilities(mon.speciesId).length > 1;
  }

  /** The ability name shown for a Pokémon (explicit choice, else the slot-1 default). */
  abilityName(mon: { speciesId: string; ability?: AbilityId }): string {
    this.lang.current();
    const id = mon.ability ?? defaultAbility(mon.speciesId);
    return id ? this.gn.ability(id) : '';
  }

  removePokemon(index: number): void {
    this.teamService.removePokemon(this.tid(), index);
  }

  // --- reordering Pokémon within a team ------------------------

  /** Nudge a Pokémon one slot earlier (-1) or later (+1). */
  movePokemon(index: number, dir: -1 | 1): void {
    this.teamService.reorderPokemon(this.tid(), index, index + dir);
  }

  onDragStart(index: number, ev: DragEvent): void {
    this.dragIndex.set(index);
    this.dragOverIndex.set(index);
    if (ev.dataTransfer) {
      ev.dataTransfer.effectAllowed = 'move';
      ev.dataTransfer.setData('text/plain', String(index)); // Firefox needs a payload
    }
  }

  onDragOver(index: number, ev: DragEvent): void {
    if (this.dragIndex() === null) return;
    ev.preventDefault(); // allow the drop
    if (ev.dataTransfer) ev.dataTransfer.dropEffect = 'move';
    if (this.dragOverIndex() !== index) this.dragOverIndex.set(index);
  }

  onDrop(index: number, ev: DragEvent): void {
    ev.preventDefault();
    const from = this.dragIndex();
    if (from !== null && from !== index) {
      this.teamService.reorderPokemon(this.tid(), from, index);
    }
    this.onDragEnd();
  }

  onDragEnd(): void {
    this.dragIndex.set(null);
    this.dragOverIndex.set(null);
  }

  moveName(id: string): string {
    return this.gn.move(id, this.movesById()[id]?.name ?? id);
  }

  /** Species name of a team slot in the active UI language (stored name is German). */
  monName(mon: { speciesNum: number; name: string }): string {
    return this.gn.species(mon.speciesNum, mon.name);
  }

  /** Item name in the active UI language. */
  itemName(id: string): string {
    return this.gn.item(id);
  }

  moveType(id: string): string {
    return this.movesById()[id]?.type ?? '';
  }

  catLabel(category: 'phys' | 'spec' | 'status'): string {
    return this.lang.t(`category.${category}`);
  }

  /** Map the pure transfer model's German error texts to translation keys. */
  private translateTransferError(error: string): string {
    const map: Record<string, string> = {
      'Die Datei ist kein gültiges JSON.': 'transfer.invalidJson',
      'Unbekanntes Dateiformat.': 'transfer.unknownFormat',
      'Die Datei stammt aus einer neueren Version der App.': 'transfer.newerVersion',
      'Die Datei enthält keine gültigen Teams.': 'transfer.noValidTeams',
    };
    return this.lang.t(map[error] ?? error);
  }

  isMoveTaken(moveId: string): boolean {
    const p = this.picker();
    if (p?.kind !== 'move') return false;
    return (this.editingTeam()?.pokemon[p.pokeIndex]?.moves ?? []).includes(moveId);
  }
}
