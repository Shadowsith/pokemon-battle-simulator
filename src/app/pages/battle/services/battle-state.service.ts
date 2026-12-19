import { Injectable, computed, inject, signal } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { MOVE_LIBRARY, Move } from '../../../core/models/move.model';
import { BattlePokemon } from '../../../core/models/pokemon.model';
import { TeamPokemon, isBattleReady } from '../../../core/models/team.model';
import { SlotPos } from '../../../core/battle/battle-format';
import { BattleBackground } from '../../../core/battle/battle-background';
import { BattleState } from '../../../core/battle/engine/battle-state';
import { LogLine } from '../../../core/battle/log-line';
import { DamageCalcService } from '../../../core/services/damage-calc.service';
import { GameNameService } from '../../../core/services/game-name.service';
import { TeamService } from '../../../core/services/team.service';
import { Command, MenuState } from '../battle.types';
import { derivePlayerTeam, fallbackOpponentMoves, makeGlurak, movesByIds } from '../battle-defaults';

/**
 * The battle page's state: the engine's {@link BattleState} plus the menu
 * (who is being commanded, chosen commands, pending target, forced
 * replacement), the field scene and the player's team from the team builder.
 * Provided by the battle page, so every battle gets a fresh instance.
 */
@Injectable()
export class BattleStateService extends BattleState {
  private readonly teamService = inject(TeamService);
  private readonly gn = inject(GameNameService);

  /** Localized species / move names for the UI language active when the battle starts. */
  readonly nameFor = (num: number, fallback?: string): string => this.gn.species(num, fallback);
  readonly moveNameFor = (id: string, fallback?: string): string => this.gn.move(id, fallback);

  /**
   * Debug-Kampf (route data `debug`): singles, one dummy per side, the debug
   * panel instead of the battle menu, and Pokémon that can't faint.
   */
  override readonly debug = inject(ActivatedRoute).snapshot.data['debug'] === true;

  /**
   * Replay playback (route `/replays/:id`, data `replay`): no engine runs
   * here, the recorded events play through the `ReplayFlow` instead.
   */
  readonly replay = inject(ActivatedRoute).snapshot.data['replay'] === true;

  readonly menuState = signal<MenuState>('main');

  /** Scene + day/night the field is drawn on; decided at the start of each battle. */
  readonly background = signal<BattleBackground>({ scene: 'grass', time: 'day' });

  /** The player position currently being given a command. */
  readonly actingPos = signal<SlotPos>(0);
  /** Commands chosen so far this turn, per player position. */
  readonly commands = signal<(Command | null)[]>([]);
  /** Positions in the order they were commanded, for "Zurück". */
  readonly commandHistory = signal<SlotPos[]>([]);
  /** A single-target move waiting for its target in the target menu. */
  readonly pendingMove = signal<Move | null>(null);
  /** A bag item waiting for its target (bagTarget menu), and the chosen target (bagMove menu). */
  readonly pendingItem = signal<string | null>(null);
  readonly pendingItemTarget = signal<number | null>(null);
  /** Player position that must be refilled after a faint (forced switch). */
  readonly replacingPos = signal<SlotPos | null>(null);

  /**
   * A menu prompt ("Was wird X tun?", "Welches Ziel?", "Warte auf …") shown
   * over the battle log on this device only. It stays up until the battle
   * writes its next log line, so prompts never reach the battle's own log
   * (which multiplayer sends to the other device).
   */
  private readonly promptState = signal<{ line: LogLine; over: LogLine | null } | null>(null);
  /** The prompt currently shown, or null. */
  readonly prompt = computed(() => {
    const p = this.promptState();
    return p && p.over === this.log() ? p.line : null;
  });
  /** The line under the battle field: the prompt, else the battle log. */
  readonly shownLine = computed(() => this.prompt() ?? this.log());

  /** The player's Pokémon currently choosing (singles: the only one). */
  readonly player = computed<BattlePokemon>(() => {
    const idx = this.activePlayer()[this.actingPos()] ?? this.activePlayer()[0];
    return this.playerTeam()[idx] ?? this.playerTeam()[0];
  });
  readonly activePlayerIndex = computed(() => this.activePlayer()[this.actingPos()] ?? -1);

  constructor() {
    super(inject(DamageCalcService));
    this.playerTeam.set(this.derivePlayerTeam());
    this.playerMovesets.set(this.derivePlayerMovesets());
    this.opponentTeam.set([makeGlurak((d) => this.hp(d), this.nameFor)]);
    this.opponentMovesets.set([fallbackOpponentMoves(this.moveNameFor)]);
  }

  /** The player's built team (default: the active one) at full health (or the prototype trio when none is ready). */
  derivePlayerTeam(built: TeamPokemon[] = this.activeMons()): BattlePokemon[] {
    return derivePlayerTeam(built, (d) => this.hp(d), this.nameFor);
  }

  /** The player's built picks per party slot, or the whole library when no team is
   *  selected (move-animation testing). */
  derivePlayerMovesets(built: TeamPokemon[] = this.activeMons()): Move[][] {
    if (!isBattleReady(built)) {
      const library = MOVE_LIBRARY.map((m) => ({ ...m, name: this.moveNameFor(m.showdownId, m.name) }));
      return this.playerTeam().map(() => library);
    }
    return built.map((mon) => movesByIds(mon.moves, this.moveNameFor));
  }

  private activeMons(): TeamPokemon[] {
    return this.teamService.activeTeam()?.pokemon ?? [];
  }

  /** Show `line` as the prompt until the next log line (null clears it). */
  setPrompt(line: LogLine | null): void {
    this.promptState.set(line ? { line, over: this.log() } : null);
  }

  /** Reset the menu for a new battle. */
  resetMenu(): void {
    this.promptState.set(null);
    this.commands.set([]);
    this.commandHistory.set([]);
    this.pendingMove.set(null);
    this.pendingItem.set(null);
    this.pendingItemTarget.set(null);
    this.replacingPos.set(null);
    this.actingPos.set(0);
    this.menuState.set('main');
  }
}

