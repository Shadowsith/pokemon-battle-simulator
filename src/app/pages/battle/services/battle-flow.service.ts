import { Injectable, inject } from '@angular/core';
import { Slot } from '../../../core/battle/battle-format';
import { BattleEngine } from '../../../core/battle/engine/battle-engine';
import { NpcController } from '../../../core/battle/engine/npc-controller';
import { MoveResolver } from '../../../core/battle/engine/resolver/move-resolver';
import { DamageCalcService } from '../../../core/services/damage-calc.service';
import { StatChangeService } from '../../../core/services/stat-change.service';
import { StatusService } from '../../../core/services/status.service';
import { BattleSetupService } from './battle-setup.service';
import { BATTLE_PRESENTER } from './dom-presenter.service';
import { BattleStateService } from './battle-state.service';
import { LocalController } from './local-controller.service';

/**
 * The battle page's side of a battle: sets it up, shows the VS intro, then
 * hands the fight to the {@link BattleEngine} (the player through the menu,
 * the NPC through the AI) and tidies the menu once it is decided.
 */
@Injectable()
export class BattleFlowService {
  private readonly state = inject(BattleStateService);
  private readonly presenter = inject(BATTLE_PRESENTER);
  private readonly setup = inject(BattleSetupService);

  readonly engine: BattleEngine;

  private introTimer: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    const calc = inject(DamageCalcService);
    this.engine = new BattleEngine(
      this.state,
      this.presenter,
      {
        player: inject(LocalController),
        opponent: new NpcController(this.state, calc, 'opponent', (ms) => this.presenter.wait(ms)),
      },
      calc,
      inject(StatusService),
      inject(StatChangeService),
    );
  }

  /** Plays out single moves (the debug panel uses it directly). */
  get resolver(): MoveResolver {
    return this.engine.resolver;
  }

  /** Set up a fresh battle and show the VS intro. */
  async startBattle(): Promise<void> {
    if (this.introTimer) clearTimeout(this.introTimer);
    const introMs = await this.setup.prepare();
    this.introTimer = setTimeout(() => this.beginFight(), introMs);
  }

  /** Stop the intro timer and the music when the page goes away. */
  dispose(): void {
    if (this.introTimer) clearTimeout(this.introTimer);
    this.presenter.stopMusic();
  }

  /** Dismiss the intro and fight it out. */
  async beginFight(): Promise<void> {
    const s = this.state;
    if (this.introTimer) {
      clearTimeout(this.introTimer);
      this.introTimer = null;
    }
    if (s.phase() !== 'intro') return;

    s.isAnimating.set(true);
    s.phase.set('fight');
    if (this.setup.opponentRoll) await this.setup.opponentRoll; // the NPC party must be rolled before send-out
    await this.engine.run();
    if (s.phase() === 'result') this.closeMenu();
  }

  /** The player gives up: the battle is lost on the spot. */
  forfeit(): void {
    this.engine.forfeit();
    this.closeMenu();
  }

  /** A voluntary switch (debug panel). */
  switchSlot(slot: Slot, to: number): Promise<void> {
    return this.engine.switchSlot(slot, to);
  }

  /** Switches a move asked for (debug panel). */
  switchOutsAfterMove(): Promise<void> {
    return this.engine.switchOutsAfterMove();
  }

  private closeMenu(): void {
    this.state.menuState.set('main');
    this.state.replacingPos.set(null);
  }
}
