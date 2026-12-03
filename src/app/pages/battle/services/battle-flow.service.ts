import { Injectable, inject } from '@angular/core';
import { Subscription } from 'rxjs';
import { Side, Slot } from '../../../core/battle/battle-format';
import { BattleEngine } from '../../../core/battle/engine/battle-engine';
import { BroadcastPresenter, FanOutPresenter } from '../../../core/battle/engine/broadcast-presenter';
import { EventPlayer } from '../../../core/battle/engine/event-player';
import { WireRequest } from '../../../core/battle/engine/events';
import { NpcController } from '../../../core/battle/engine/npc-controller';
import { Perspective } from '../../../core/battle/engine/perspective';
import { RemoteController, answerRequest } from '../../../core/battle/engine/remote-controller';
import { MoveResolver } from '../../../core/battle/engine/resolver/move-resolver';
import { L } from '../../../core/battle/log-line';
import { MOVE_LIBRARY, Move } from '../../../core/models/move.model';
import { BattleLink } from '../../../core/multiplayer/battle-link';
import { SessionService } from '../../../core/multiplayer/session.service';
import { DamageCalcService } from '../../../core/services/damage-calc.service';
import { GameNameService } from '../../../core/services/game-name.service';
import { StatChangeService } from '../../../core/services/stat-change.service';
import { StatusService } from '../../../core/services/status.service';
import { BattleSetupService } from './battle-setup.service';
import { BATTLE_PRESENTER } from './dom-presenter.service';
import { BattleStateService } from './battle-state.service';
import { LocalController } from './local-controller.service';

/**
 * The battle page's side of a battle: sets it up, shows the VS intro, then
 * hands the fight over and tidies the menu once it is decided.
 *
 * - Single player: the {@link BattleEngine} runs here, the player through
 *   the menu, the NPC through the AI.
 * - Multiplayer host: the same, but the other side is a
 *   {@link RemoteController} and every presenter call also goes to the guest.
 * - Multiplayer guest: no engine; an {@link EventPlayer} replays the host's
 *   events and the host's questions go to the menu.
 */
@Injectable()
export class BattleFlowService {
  private readonly state = inject(BattleStateService);
  private readonly dom = inject(BATTLE_PRESENTER);
  private readonly setup = inject(BattleSetupService);
  private readonly local = inject(LocalController);
  private readonly session = inject(SessionService);
  private readonly gn = inject(GameNameService);

  readonly engine: BattleEngine;

  /** Set in a multiplayer battle. */
  private readonly link: BattleLink | null = this.setup.multiplayer;
  /** Multiplayer host: sends what this screen shows to the guest. */
  private readonly broadcast: BroadcastPresenter | null = null;
  /** Multiplayer guest: the question the menu is answering right now. */
  private openRequest: string | null = null;
  private readonly subs = new Subscription();
  private readonly moves = new Map<string, Move | undefined>();
  private introTimer: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    const calc = inject(DamageCalcService);
    const host = this.link?.host ? this.link : null;
    let opponent: NpcController | RemoteController = new NpcController(this.state, calc, 'opponent', (ms) =>
      this.dom.wait(ms),
    );
    if (host) {
      const broadcast = new BroadcastPresenter(this.state, (e) => host.sendEvent(e));
      const remote = new RemoteController(
        host.other.side,
        (r) => host.sendRequest(r),
        () => broadcast.seq,
        () => this.endBy(host.other.side),
      );
      this.broadcast = broadcast;
      opponent = remote;
      this.subs.add(host.answers$.subscribe(({ requestId, answer }) => remote.receive(requestId, answer)));
      this.subs.add(host.lost$.subscribe(() => this.guestLost()));
    }
    this.engine = new BattleEngine(
      this.state,
      this.broadcast ? new FanOutPresenter(this.dom, this.broadcast) : this.dom,
      { player: this.local, opponent },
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

  /** Stop the intro timer and the music when the page goes away; a multiplayer session ends with it. */
  dispose(): void {
    if (this.introTimer) clearTimeout(this.introTimer);
    this.dom.stopMusic();
    this.subs.unsubscribe();
    if (this.link) void this.session.leave();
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
    if (this.link) this.local.waitingPrompt = L('battle.log.waitingFor', { npc: s.npcName() });
    if (this.link && !this.link.host) {
      await this.mirror(this.link);
    } else {
      if (this.setup.opponentRoll) await this.setup.opponentRoll; // the NPC party must be rolled before send-out
      await this.engine.run();
      this.broadcast?.flush(); // the result itself is no presenter call
    }
    if (s.phase() === 'result') this.finish();
  }

  /** The player gives up: the battle is lost on the spot (a guest asks the host to end it). */
  forfeit(): void {
    if (this.link && !this.link.host) {
      if (this.openRequest) this.link.answer(this.openRequest, { kind: 'forfeit' });
      this.openRequest = null;
      this.local.cancel();
      this.state.menuState.set('main');
      this.state.isAnimating.set(true); // the result comes back from the host
      return;
    }
    this.endBy('player');
  }

  /** A voluntary switch (debug panel). */
  switchSlot(slot: Slot, to: number): Promise<void> {
    return this.engine.switchSlot(slot, to);
  }

  /** Switches a move asked for (debug panel). */
  switchOutsAfterMove(): Promise<void> {
    return this.engine.switchOutsAfterMove();
  }

  /** `side` gives up (the player here, or the guest through its answer). */
  private endBy(side: Side): void {
    if (this.state.phase() !== 'fight') return;
    this.engine.forfeit(side);
    this.broadcast?.flush();
    this.finish();
  }

  /** Host: the guest stopped answering - it loses the battle. */
  private guestLost(): void {
    if (this.state.phase() !== 'fight' || !this.link) return;
    this.engine.forfeit(this.link.other.side);
    this.state.log.set(L('multiplayer.connectionLost', { npc: this.state.npcName() }));
    this.finish();
  }

  /** Guest: the host is gone - the battle ends without a result. */
  private hostLost(): void {
    const s = this.state;
    if (s.phase() === 'result') return;
    s.outcome.set(null);
    s.log.set(L('multiplayer.connectionLost', { npc: s.npcName() }));
    s.phase.set('result');
    this.finish();
  }

  /** Guest: replay the host's battle until it is decided. */
  private async mirror(link: BattleLink): Promise<void> {
    const view = new Perspective(link.me.side, () => this.state.npcName());
    const player = new EventPlayer(
      this.state,
      this.dom,
      view,
      (id) => this.moveFor(id),
      (dexId, name) => this.gn.species(dexId, name),
    );
    this.subs.add(link.events$.subscribe((e) => player.push(e)));
    this.subs.add(link.requests$.subscribe((r) => void this.answer(link, player, view, r)));
    this.subs.add(link.lost$.subscribe(() => this.hostLost()));
    await player.ended;
  }

  /** Guest: once the screen has caught up with the question, ask the menu and send the answer. */
  private async answer(link: BattleLink, player: EventPlayer, view: Perspective, request: WireRequest): Promise<void> {
    await player.played(request.afterSeq);
    if (this.state.phase() !== 'fight') return;
    this.openRequest = request.requestId;
    const answer = await answerRequest(request, this.local, view, (id) => this.moveFor(id));
    if (this.openRequest !== request.requestId) return; // given up meanwhile
    this.openRequest = null;
    link.answer(request.requestId, answer);
  }

  /** A move by id, named in this device's language. */
  private moveFor(id: string): Move | undefined {
    if (!this.moves.has(id)) {
      const move = MOVE_LIBRARY.find((m) => m.showdownId === id);
      this.moves.set(id, move && { ...move, name: this.gn.move(id, move.name) });
    }
    return this.moves.get(id);
  }

  /** The battle is decided: drop open questions and close the menu. */
  private finish(): void {
    const s = this.state;
    this.local.cancel();
    s.isAnimating.set(false);
    s.menuState.set('main');
    s.replacingPos.set(null);
    s.setPrompt(null);
  }
}
