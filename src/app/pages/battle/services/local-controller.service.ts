import { Injectable, inject, signal } from '@angular/core';
import { Slot } from '../../../core/battle/battle-format';
import { Command, CommandRequest, SideController } from '../../../core/battle/engine/controller';
import { L, LogLine, monRef } from '../../../core/battle/log-line';
import { BattleStateService } from './battle-state.service';

/**
 * The player on this device: answers the battle's requests through the
 * battle menu. The flow awaits a request; the page's menu handlers call
 * {@link commit}, {@link undo} and {@link pick}, which resolve it. The menu
 * offers exactly what the open {@link requests} allow (moves, PP, locks).
 * Provided by the battle page.
 */
@Injectable()
export class LocalController implements SideController {
  private readonly state = inject(BattleStateService);

  /** What the player's positions may do this turn; empty while no command is asked for. */
  readonly requests = signal<CommandRequest[]>([]);
  /** Multiplayer: shown once the player's commands are in and the other device still decides. */
  waitingPrompt: LogLine | null = null;
  /** Multiplayer: turn timer from the host's start config (ms); 0 = off. */
  turnMs = 0;
  /** Multiplayer: seconds left on the open question, shown in the menu; null when no timer runs. */
  readonly turnLeft = signal<number | null>(null);

  private resolveCommands: ((cmds: (Command | null)[]) => void) | null = null;
  private resolvePick: ((partyIdx: number) => void) | null = null;
  private turnTimer: ReturnType<typeof setInterval> | null = null;

  chooseCommands(requests: CommandRequest[], announce: boolean): Promise<(Command | null)[]> {
    const s = this.state;
    this.requests.set(requests);
    s.commands.set([]);
    s.commandHistory.set([]);
    s.pendingMove.set(null);
    s.pendingItem.set(null);
    s.pendingItemTarget.set(null);
    s.actingPos.set(requests[0].slot.pos);
    s.menuState.set('main');
    s.setPrompt(announce ? L('battle.log.whatWillDo', { name: monRef(s.player()) }) : null);
    s.isAnimating.set(false);
    this.startTurnTimer();
    return new Promise((resolve) => (this.resolveCommands = resolve));
  }

  chooseReplacement(slot: Slot): Promise<number> {
    return this.askPick(slot, 'battle.log.switchInAsk');
  }

  chooseBatonTaker(slot: Slot): Promise<number> {
    return this.askPick(slot, 'battle.log.batonPassAsk');
  }

  choosePivotTaker(slot: Slot): Promise<number> {
    return this.askPick(slot, 'battle.log.pivotAsk');
  }

  /** The open request of player position `pos`. */
  requestFor(pos: number): CommandRequest | undefined {
    return this.requests().find((r) => r.slot.pos === pos);
  }

  /** Whether the menu is waiting for a Pokémon pick (replacement / Baton Pass). */
  get picking(): boolean {
    return this.resolvePick !== null;
  }

  /** Record the acting Pokémon's command; ask the next one or hand the turn's commands over. */
  commit(cmd: Command): void {
    const s = this.state;
    const pos = s.actingPos();
    s.commands.update((c) => {
      const next = [...c];
      next[pos] = cmd;
      return next;
    });
    s.commandHistory.update((h) => [...h, pos]);
    const next = this.requests().find((r) => r.slot.pos > pos);
    if (next) {
      s.actingPos.set(next.slot.pos);
      s.menuState.set('main');
      return;
    }
    // The turn starts: hand the commands over and close the menu.
    const resolve = this.resolveCommands;
    const commands = s.commands();
    this.resolveCommands = null;
    this.stopTurnTimer();
    this.requests.set([]);
    s.commands.set([]);
    s.commandHistory.set([]);
    s.pendingMove.set(null);
    s.pendingItem.set(null);
    s.pendingItemTarget.set(null);
    s.menuState.set('main');
    s.isAnimating.set(true);
    if (this.waitingPrompt) s.setPrompt(this.waitingPrompt);
    resolve?.(commands);
  }

  /** Doubles: take back the previous Pokémon's command. */
  undo(): void {
    const s = this.state;
    const hist = s.commandHistory();
    if (!hist.length) return;
    const pos = hist[hist.length - 1];
    s.commandHistory.set(hist.slice(0, -1));
    s.commands.update((c) => c.map((cmd, i) => (i === pos ? null : cmd)));
    s.pendingMove.set(null);
    s.pendingItem.set(null);
    s.pendingItemTarget.set(null);
    s.actingPos.set(pos);
    s.menuState.set('main');
  }

  /** The player picked a Pokémon for the pending replacement / Baton Pass. */
  pick(partyIdx: number): void {
    const s = this.state;
    const resolve = this.resolvePick;
    if (!resolve) return;
    this.resolvePick = null;
    this.stopTurnTimer();
    s.isAnimating.set(true);
    s.menuState.set('main');
    s.replacingPos.set(null);
    s.setPrompt(this.waitingPrompt);
    resolve(partyIdx);
  }

  /** Drop any open question (the battle ended while the player was deciding). */
  cancel(): void {
    this.resolveCommands = null;
    this.resolvePick = null;
    this.requests.set([]);
    this.stopTurnTimer();
  }

  private askPick(slot: Slot, logKey: string): Promise<number> {
    const s = this.state;
    s.replacingPos.set(slot.pos);
    s.menuState.set('pokemon');
    s.setPrompt(L(logKey));
    s.isAnimating.set(false);
    this.startTurnTimer();
    return new Promise((resolve) => (this.resolvePick = resolve));
  }

  /** Count the turn timer down once per second while a question is open. */
  private startTurnTimer(): void {
    this.stopTurnTimer();
    if (this.turnMs <= 0) return;
    this.turnLeft.set(Math.round(this.turnMs / 1000));
    this.turnTimer = setInterval(() => {
      const left = this.turnLeft();
      if (left === null) return;
      this.turnLeft.set(Math.max(0, left - 1));
    }, 1000);
  }

  private stopTurnTimer(): void {
    if (this.turnTimer) clearInterval(this.turnTimer);
    this.turnTimer = null;
    this.turnLeft.set(null);
  }
}
