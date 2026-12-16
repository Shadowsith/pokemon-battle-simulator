import { Injectable, inject, signal } from '@angular/core';
import { Subscription } from 'rxjs';
import { Side, otherSide } from '../../../core/battle/battle-format';
import { EventPlayer } from '../../../core/battle/engine/event-player';
import { BattlePresenter } from '../../../core/battle/engine/presenter';
import { SpectatorPerspective } from '../../../core/battle/engine/spectator-perspective';
import { BattleView, ViewPatch, isCoopMode, isTeamMode } from '../../../core/battle/engine/events';
import { teamName } from '../../../core/multiplayer/start-config';
import { LogLine } from '../../../core/battle/log-line';
import { MOVE_LIBRARY, Move } from '../../../core/models/move.model';
import { BattleLink } from '../../../core/multiplayer/battle-link';
import { GameNameService } from '../../../core/services/game-name.service';
import { BATTLE_PRESENTER } from './dom-presenter.service';
import { BattleStateService } from './battle-state.service';

/**
 * One event player's view: blank once retired, so a player whose side was
 * switched away from writes nothing into the shared state any more. The base
 * only rewrites log lines for a mirrored (or partnered) seat; a spectator on
 * the watched side needs its own lines retold too.
 */
class RetirableSpectatorView extends SpectatorPerspective {
  private retired = false;
  private readonly rewriteLog: boolean;

  constructor(
    side: Side,
    npcName: () => string,
    partnerName: (() => string) | null,
    watchedName: () => string,
  ) {
    super(side, npcName, partnerName, watchedName);
    this.rewriteLog = side !== 'opponent' && !partnerName;
  }

  retire(): void {
    this.retired = true;
  }

  override view(patch: ViewPatch): ViewPatch {
    if (this.retired) return {};
    const out = super.view(patch);
    return this.rewriteLog && out.log ? { ...out, log: this.line(out.log) } : out;
  }
}

/**
 * One event player's presenter: `retire()` lets the call in flight finish
 * (the tail of the old animation) and freezes every call after it — a promise
 * that never resolves, so its pump stops for good. Without this a
 * switched-away player would keep draining its queued events.
 */
class RetirablePresenter implements BattlePresenter {
  private retired = false;

  constructor(private readonly dom: BattlePresenter) {}

  retire(): void {
    this.retired = true;
  }

  private async run(call: () => Promise<unknown> | void): Promise<void> {
    if (this.retired) await new Promise<void>(() => undefined); // frozen for good
    await call();
  }

  wait(ms: number): Promise<void> {
    return this.run(() => this.dom.wait(ms));
  }

  moveSound(move: Move): void {
    void this.run(() => this.dom.moveSound(move));
  }

  hitSound(effectiveness: number): void {
    void this.run(() => this.dom.hitSound(effectiveness));
  }

  cry(dexId: number, faint?: boolean): void {
    void this.run(() => this.dom.cry(dexId, faint));
  }

  stopMusic(): void {
    void this.run(() => this.dom.stopMusic());
  }

  playMove(move: Move, user: Parameters<BattlePresenter['playMove']>[1], target: Parameters<BattlePresenter['playMove']>[2], phase?: 'charge' | 'release'): Promise<void> {
    return this.run(() => this.dom.playMove(move, user, target, phase));
  }

  hitFlash(slot: Parameters<BattlePresenter['hitFlash']>[0], move: Move): Promise<void> {
    return this.run(() => this.dom.hitFlash(slot, move));
  }

  dodge(slot: Parameters<BattlePresenter['dodge']>[0]): Promise<void> {
    return this.run(() => this.dom.dodge(slot));
  }

  blownAway(slot: Parameters<BattlePresenter['blownAway']>[0]): Promise<void> {
    return this.run(() => this.dom.blownAway(slot));
  }

  protect(move: Move, user: Parameters<BattlePresenter['protect']>[1], foe: Parameters<BattlePresenter['protect']>[2]): Promise<void> {
    return this.run(() => this.dom.protect(move, user, foe));
  }

  guard(move: Move, slots: Parameters<BattlePresenter['guard']>[1]): Promise<void> {
    return this.run(() => this.dom.guard(move, slots));
  }

  blocked(slot: Parameters<BattlePresenter['blocked']>[0]): Promise<void> {
    return this.run(() => this.dom.blocked(slot));
  }

  useItem(itemId: string, slot: Parameters<BattlePresenter['useItem']>[1]): Promise<void> {
    return this.run(() => this.dom.useItem(itemId, slot));
  }

  substitute(slot: Parameters<BattlePresenter['substitute']>[0], swap: () => void): Promise<void> {
    return this.run(() => this.dom.substitute(slot, swap));
  }

  substituteFade(slot: Parameters<BattlePresenter['substituteFade']>[0], swap: () => void): Promise<void> {
    return this.run(() => this.dom.substituteFade(slot, swap));
  }

  hide(slots: Parameters<BattlePresenter['hide']>[0]): void {
    void this.run(() => this.dom.hide(slots));
  }

  prepareSendOut(slot: Parameters<BattlePresenter['prepareSendOut']>[0]): Promise<void> {
    return this.run(() => this.dom.prepareSendOut(slot));
  }

  sendOut(slot: Parameters<BattlePresenter['sendOut']>[0]): Promise<void> {
    return this.run(() => this.dom.sendOut(slot));
  }

  recall(slot: Parameters<BattlePresenter['recall']>[0]): Promise<void> {
    return this.run(() => this.dom.recall(slot));
  }

  faint(slot: Parameters<BattlePresenter['faint']>[0]): Promise<void> {
    return this.run(() => this.dom.faint(slot));
  }
}

/**
 * A spectator's side of a multiplayer battle: the guest's replay of
 * `BattleFlowService.mirror` minus the request handling (a spectator is
 * never asked), plus the side switch. Switching disposes the old event
 * player's subscriptions and retires its view and presenter before a fresh
 * {@link SpectatorPerspective} and player are built around the flipped
 * `watchSide`; the resync's next snapshot then resets the new player. The
 * snapshot stream replays its latest snapshot on re-subscribe, so the new
 * player is reset twice (once stale, once fresh) — harmless.
 */
@Injectable()
export class SpectatorFlow {
  private readonly state = inject(BattleStateService);
  private readonly dom = inject(BATTLE_PRESENTER);
  private readonly gn = inject(GameNameService);

  private link: BattleLink | null = null;
  private player: EventPlayer | null = null;
  private view: RetirableSpectatorView | null = null;
  private presenter: RetirablePresenter | null = null;
  private onHostLost: () => void = () => undefined;
  private subs = new Subscription();
  private readonly moves = new Map<string, Move | undefined>();

  /** The watched trainer's name (the bar label follows a side switch). */
  readonly watched = signal('');
  /** The trainer facing the watched side (the NPC in coop). */
  readonly other = signal('');
  /** The watched trainer's avatar (intro and result screens). */
  readonly watchedAvatar = signal('');
  /** False in coop: the NPC side holds no seat to switch to. */
  readonly canSwitch = signal(false);

  /** Replay `link`'s battle; a lost host ends it like a guest's (`onHostLost`). */
  start(link: BattleLink, onHostLost: () => void): void {
    if (this.link === link) return; // startBattle and beginFight both hand over
    this.link = link;
    this.onHostLost = onHostLost;
    this.attach();
  }

  /** Watch the other side: a fresh perspective and player, then a host resync. */
  switchSide(): void {
    const link = this.link;
    if (!link || !link.spectator) return;
    const target = otherSide(link.watchSide);
    if (!link.config.seats.some((s) => s.side === target)) return; // coop: no seat on the NPC side
    link.watchSide = target;
    this.attach();
    link.resync();
  }

  /** The spectator's result line ("X hat gewonnen!"); null while undecided. */
  result(outcome: 'win' | 'loss' | null): LogLine | null {
    return this.view?.result(outcome) ?? null;
  }

  /** Drop the player and its subscriptions (the page goes away). */
  dispose(): void {
    this.retire();
    this.subs.unsubscribe();
    this.link = null;
    this.player = null;
    this.view = null;
    this.presenter = null;
  }

  /** (Re)build the perspective and the event player for the current watchSide. */
  private attach(): void {
    const link = this.link!;
    this.retire();
    this.subs.unsubscribe();
    this.subs = new Subscription();
    const coop = isCoopMode(link.config.mode);
    // 2 vs 2: both sides are teams of two, named "A & B".
    const team = isTeamMode(link.config.mode);
    const watchedName = team ? teamName(link.config, link.watchSide) : link.me.name;
    const otherName = team ? teamName(link.config, otherSide(link.watchSide)) : link.other.name;
    const view = new RetirableSpectatorView(
      link.me.side,
      () => this.state.npcName(),
      coop ? () => link.other.name : null,
      () => watchedName,
    );
    const presenter = new RetirablePresenter(this.dom);
    const player = new EventPlayer(
      this.state,
      presenter,
      view,
      (id) => this.moveFor(id),
      (dexId, name) => this.gn.species(dexId, name),
    );
    this.view = view;
    this.presenter = presenter;
    this.player = player;
    this.watched.set(watchedName);
    this.other.set(coop ? this.state.npcName() : otherName);
    this.watchedAvatar.set(link.me.avatarId);
    this.canSwitch.set(link.config.seats.some((s) => s.side !== link.watchSide));
    // PvP: the trainer facing the field's bottom changes with the side.
    if (!coop) {
      this.state.npcAvatarId.set(link.other.avatarId);
      this.state.npcNameOverride.set(otherName);
    }
    // The buffered snapshot must arrive before the buffered events, so the
    // reset comes first and the newer buffered events replay after it.
    this.subs.add(link.snapshots$.subscribe((m) => player.reset(m.view as BattleView, m.seq)));
    this.subs.add(link.events$.subscribe((e) => player.push(e)));
    this.subs.add(link.lost$.subscribe(() => this.onHostLost()));
  }

  /** The previous player stops for good: no state writes, no further animation. */
  private retire(): void {
    this.view?.retire();
    this.presenter?.retire();
  }

  /** A move by id, named in this device's language. */
  private moveFor(id: string): Move | undefined {
    if (!this.moves.has(id)) {
      const move = MOVE_LIBRARY.find((m) => m.showdownId === id);
      this.moves.set(id, move && { ...move, name: this.gn.move(id, move.name) });
    }
    return this.moves.get(id);
  }
}
