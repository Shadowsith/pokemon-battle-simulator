import { Component, computed, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { IonContent, IonButton, IonIcon } from '@ionic/angular/standalone';
import { TranslatePipe } from '@ngx-translate/core';
import '../../shared/icons';
import { isBattleReady } from '../../core/models/team.model';
import { TRAINER_AVATARS } from '../../core/models/trainer.model';
import {
  CustomBattleConfig,
  clampConfig,
  defaultCustomBattleConfig,
} from '../../core/models/custom-battle.model';
import { TeamService } from '../../core/services/team.service';
import { CustomBattleService } from '../../core/services/custom-battle.service';
import { CustomBattleEditorComponent } from '../../shared/custom-battle-editor/custom-battle-editor.component';
import { ItemRulesComponent } from '../../shared/item-rules/item-rules.component';
import { ItemRules } from '../../core/models/item-rules.model';
import { TrainerImageDirective } from '../../shared/trainer-image/trainer-image.directive';

@Component({
  selector: 'app-custom-battle',
  standalone: true,
  imports: [
    TrainerImageDirective,
    IonContent,
    IonButton,
    IonIcon,
    RouterLink,
    TranslatePipe,
    CustomBattleEditorComponent,
    ItemRulesComponent,
  ],
  templateUrl: './custom-battle.page.html',
  styleUrl: './custom-battle.page.scss',
})
export class CustomBattlePage {
  private readonly router = inject(Router);
  readonly teamService = inject(TeamService);
  readonly customBattleSvc = inject(CustomBattleService);

  readonly avatars = TRAINER_AVATARS;

  readonly config = signal<CustomBattleConfig>(defaultCustomBattleConfig());
  readonly presetId = signal<string>('');
  readonly saveName = signal<string>('');

  readonly canStart = computed(() => {
    const c = this.config();
    if (c.mode === 'random') return true;
    return isBattleReady(c.team) && c.team.every((m) => m.moves.length >= 1);
  });

  /** Doubles needs at least two Pokémon in the player's active team. */
  readonly canDouble = computed(() => (this.teamService.activeTeam()?.pokemon.length ?? 0) >= 2);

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

  /** Opponent editor (rules, mode and hand-built team) from <app-custom-battle-editor>. */
  setConfig(config: CustomBattleConfig): void {
    this.config.set(clampConfig(config));
  }

  /** Bag item rules from <app-item-rules>. */
  setItems(items: ItemRules): void {
    this.config.update((c) => clampConfig({ ...c, items }));
  }

  // --- avatar --------------------------------------------------

  get avatarEnabled(): boolean {
    return this.config().avatarId !== null;
  }

  toggleAvatar(on: boolean): void {
    this.config.update((c) =>
      clampConfig({ ...c, avatarId: on ? (c.avatarId ?? this.avatars[0]?.id ?? null) : null }),
    );
  }

  chooseAvatar(id: string): void {
    this.config.update((c) => clampConfig({ ...c, avatarId: id }));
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
