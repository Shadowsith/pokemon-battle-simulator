import { Component, computed, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { IonContent, IonButton, IonIcon } from '@ionic/angular/standalone';
import { TranslatePipe } from '@ngx-translate/core';
import '../../shared/icons';
import { frontSpritePath, typeColor } from '../../core/models/pokemon.model';
import {
  MOVES_PER_POKEMON,
  MoveInfo,
  SpeciesInfo,
  isBattleReady,
} from '../../core/models/team.model';
import { germanSpeciesName } from '../../core/models/species-names.de';
import { TRAINER_AVATARS } from '../../core/models/trainer.model';
import {
  CustomBattleConfig,
  OpponentMode,
  RandomOpponentRules,
  clampConfig,
  defaultCustomBattleConfig,
} from '../../core/models/custom-battle.model';
import { DexDataService } from '../../core/services/dex-data.service';
import { GameNameService } from '../../core/services/game-name.service';
import { LanguageService } from '../../core/services/language.service';
import { TeamService } from '../../core/services/team.service';
import { CustomBattleService } from '../../core/services/custom-battle.service';
import { heldItem, knownItemId } from '../../core/models/item.model';
import type { NatureId } from '../../core/models/nature.model';
import { AbilityId, speciesAbilities } from '../../core/models/ability.model';
import { AbilitySelectComponent } from '../../shared/ability-select/ability-select.component';
import { ItemIconComponent } from '../../shared/item-icon/item-icon.component';
import { ItemPickerComponent } from '../../shared/item-picker/item-picker.component';
import { NatureSelectComponent } from '../../shared/nature-select/nature-select.component';
import { OpponentRulesComponent } from '../../shared/opponent-rules/opponent-rules.component';
import { ItemRulesComponent } from '../../shared/item-rules/item-rules.component';
import { ItemRules } from '../../core/models/item-rules.model';
import { TrainerImageDirective } from '../../shared/trainer-image/trainer-image.directive';

type Picker = { kind: 'species' } | { kind: 'move'; pokeIndex: number; slot: number };

@Component({
  selector: 'app-custom-battle',
  standalone: true,
  imports: [TrainerImageDirective, 
    IonContent,
    IonButton,
    IonIcon,
    RouterLink,
    TranslatePipe,
    ItemIconComponent,
    ItemPickerComponent,
    NatureSelectComponent,
    AbilitySelectComponent,
    OpponentRulesComponent,
    ItemRulesComponent,
  ],
  templateUrl: './custom-battle.page.html',
  styleUrl: './custom-battle.page.scss',
})
export class CustomBattlePage {
  private readonly router = inject(Router);
  private readonly dex = inject(DexDataService);
  private readonly lang = inject(LanguageService);
  private readonly gn = inject(GameNameService);
  readonly teamService = inject(TeamService);
  readonly customBattleSvc = inject(CustomBattleService);

  readonly avatars = TRAINER_AVATARS;
  readonly spritePath = frontSpritePath;
  readonly typeColor = typeColor;
  readonly moveSlots = Array.from({ length: MOVES_PER_POKEMON }, (_, i) => i);

  readonly config = signal<CustomBattleConfig>(defaultCustomBattleConfig());
  readonly presetId = signal<string>('');
  readonly saveName = signal<string>('');

  readonly species = signal<SpeciesInfo[]>([]);
  readonly movesById = signal<Record<string, MoveInfo>>({});

  readonly picker = signal<Picker | null>(null);
  /** Opponent slot whose held item is being chosen, or null. */
  readonly itemPickerIndex = signal<number | null>(null);
  readonly heldItem = heldItem;
  readonly search = signal('');
  private readonly legalMoveIds = signal<string[]>([]);

  readonly slotIndexes = computed(() =>
    Array.from({ length: this.config().opponentCount }, (_, i) => i),
  );

  readonly canAddMon = computed(() => this.config().team.length < this.config().opponentCount);

  readonly canStart = computed(() => {
    const c = this.config();
    if (c.mode === 'random') return true;
    return isBattleReady(c.team) && c.team.every((m) => m.moves.length >= 1);
  });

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

  constructor() {
    this.dex.species().then((s) => this.species.set(s));
    this.dex.moves().then((m) => this.movesById.set(m));
  }

  // --- presets -----------------------------------------------------

  loadPreset(id: string): void {
    this.presetId.set(id);
    const p = this.customBattleSvc.get(id);
    if (p) this.config.set(clampConfig(cloneConfig(p.config)));
  }

  deletePreset(): void {
    const id = this.presetId();
    if (!id) return;
    this.customBattleSvc.remove(id);
    this.presetId.set('');
  }

  savePreset(): void {
    const name = this.saveName().trim();
    if (!name) return;
    this.customBattleSvc.save(name, clampConfig(this.config()));
    const match = this.customBattleSvc.saved().find((s) => s.name === name);
    if (match) this.presetId.set(match.id);
  }

  // --- top-level config -----------------------------------------

  private patch(fn: (c: CustomBattleConfig) => CustomBattleConfig): void {
    this.config.update((c) => clampConfig(fn({ ...c })));
  }

  /** Doubles needs at least two Pokémon in the player's active team. */
  readonly canDouble = computed(() => (this.teamService.activeTeam()?.pokemon.length ?? 0) >= 2);

  /** Format, background, team size and type rules from <app-opponent-rules>. */
  setRules(rules: RandomOpponentRules): void {
    this.patch((c) => ({ ...c, ...rules }));
  }

  setMode(mode: OpponentMode): void {
    this.patch((c) => ({ ...c, mode }));
  }

  /** Bag item rules from <app-item-rules>. */
  setItems(items: ItemRules): void {
    this.patch((c) => ({ ...c, items }));
  }

  /** Random mode only: roll a random nature per NPC Pokémon. */
  setRandomNatures(on: boolean): void {
    this.patch((c) => ({ ...c, randomNatures: on }));
  }

  // --- avatar --------------------------------------------------

  get avatarEnabled(): boolean {
    return this.config().avatarId !== null;
  }

  toggleAvatar(on: boolean): void {
    this.patch((c) => ({
      ...c,
      avatarId: on ? (c.avatarId ?? this.avatars[0]?.id ?? null) : null,
    }));
  }

  chooseAvatar(id: string): void {
    this.patch((c) => ({ ...c, avatarId: id }));
  }

  // --- opponent team editor ----------------------------------

  copyPlayerTeam(teamId: string): void {
    const team = this.teamService.team(teamId);
    if (!team) return;
    this.patch((c) => ({
      ...c,
      team: team.pokemon.slice(0, c.opponentCount).map((p) => ({
        speciesNum: p.speciesNum,
        speciesId: p.speciesId,
        name: p.name,
        types: [...p.types],
        moves: [...p.moves],
        item: p.item ?? null,
        ...(p.nature ? { nature: p.nature } : {}),
        ...(p.ability ? { ability: p.ability } : {}),
      })),
    }));
  }

  openSpeciesPicker(): void {
    if (!this.canAddMon()) return;
    this.search.set('');
    this.picker.set({ kind: 'species' });
  }

  openMovePicker(pokeIndex: number, slot: number): void {
    this.search.set('');
    this.legalMoveIds.set([]);
    this.picker.set({ kind: 'move', pokeIndex, slot });
    const speciesId = this.config().team[pokeIndex]?.speciesId;
    if (speciesId) this.dex.legalMoves(speciesId).then((ids) => this.legalMoveIds.set(ids));
  }

  closePicker(): void {
    this.picker.set(null);
  }

  pickSpecies(s: SpeciesInfo): void {
    this.patch((c) =>
      c.team.length >= c.opponentCount
        ? c
        : {
            ...c,
            team: [
              ...c.team,
              {
                speciesNum: s.num,
                speciesId: s.id,
                name: germanSpeciesName(s.num, s.name),
                types: s.types,
                moves: [],
              },
            ],
          },
    );
    this.closePicker();
  }

  pickMove(moveId: string | null): void {
    const p = this.picker();
    if (p?.kind !== 'move') return;
    this.patch((c) => ({
      ...c,
      team: c.team.map((mon, i) => {
        if (i !== p.pokeIndex) return mon;
        const moves = [...mon.moves];
        if (moveId === null) {
          moves.splice(p.slot, 1);
        } else {
          if (moves.includes(moveId)) return mon;
          moves[p.slot] = moveId;
        }
        return { ...mon, moves: moves.filter(Boolean).slice(0, MOVES_PER_POKEMON) };
      }),
    }));
    this.closePicker();
  }

  pickItem(itemId: string | null): void {
    const index = this.itemPickerIndex();
    if (index !== null) {
      this.patch((c) => ({
        ...c,
        team: c.team.map((mon, i) => (i === index ? { ...mon, item: knownItemId(itemId) } : mon)),
      }));
    }
    this.itemPickerIndex.set(null);
  }

  /** Set the opponent slot's nature (the neutral default when cleared). */
  setNature(index: number, nature: NatureId): void {
    this.patch((c) => ({
      ...c,
      team: c.team.map((mon, i) => (i === index ? { ...mon, nature } : mon)),
    }));
  }

  /** Set the opponent slot's ability (the slot-1 default when cleared). */
  setAbility(index: number, ability: AbilityId): void {
    this.patch((c) => ({
      ...c,
      team: c.team.map((mon, i) => (i === index ? { ...mon, ability } : mon)),
    }));
  }

  /** True when the species has more than one selectable ability (then the picker is shown). */
  hasAbilityChoice(mon: { speciesId: string }): boolean {
    return speciesAbilities(mon.speciesId).length > 1;
  }

  removeMon(index: number): void {
    this.patch((c) => ({ ...c, team: c.team.filter((_, i) => i !== index) }));
  }

  isMoveTaken(moveId: string): boolean {
    const p = this.picker();
    if (p?.kind !== 'move') return false;
    return (this.config().team[p.pokeIndex]?.moves ?? []).includes(moveId);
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

  // --- launch ------------------------------------------------

  start(): void {
    if (!this.canStart()) return;
    this.customBattleSvc.set(clampConfig(this.config()));
    this.router.navigateByUrl('/battle');
  }
}

function cloneConfig(c: CustomBattleConfig): CustomBattleConfig {
  return JSON.parse(JSON.stringify(c)) as CustomBattleConfig;
}
