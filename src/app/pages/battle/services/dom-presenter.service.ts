import { Injectable, InjectionToken, inject } from '@angular/core';
import { Slot } from '../../../core/battle/battle-format';
import { bagItem, bagItemIconPath } from '../../../core/models/bag-item.model';
import { BattlePresenter } from '../../../core/battle/engine/presenter';
import { Move } from '../../../core/models/move.model';
import { typeColor } from '../../../core/models/pokemon.model';
import { AudioService } from '../../../core/services/audio.service';
import { MoveAnimationService } from '../../../core/services/move-animation.service';
import { BattleStageService } from './battle-stage.service';

/** The presenter the battle services use; the battle page provides {@link DomPresenter}. */
export const BATTLE_PRESENTER = new InjectionToken<BattlePresenter>('BattlePresenter');

const PROTECT_COLOR: Record<string, string> = { kingsshield: '#c9b458' };
const GUARD_COLOR: Record<string, string> = { wideguard: '#b98a4b', quickguard: '#e0703c' };
const SHIELD_COLOR = '#7fd3ff';

/**
 * {@link BattlePresenter} on the battle page: maps each call to the move
 * animations, sounds and pacing waits on the page's field. Provided by the
 * battle page, next to the {@link BattleStageService} it draws on.
 */
@Injectable()
export class DomPresenter implements BattlePresenter {
  private readonly stage = inject(BattleStageService);
  private readonly animation = inject(MoveAnimationService);
  private readonly audio = inject(AudioService);

  wait(ms: number): Promise<void> {
    return this.stage.wait(ms);
  }

  moveSound(move: Move): void {
    this.audio.playMove(move.showdownId);
  }

  hitSound(effectiveness: number): void {
    this.audio.playHit(effectiveness);
  }

  cry(dexId: number, faint = false): void {
    this.audio.playCry(dexId, faint);
  }

  stopMusic(): void {
    this.audio.stopBattleMusic();
  }

  playMove(move: Move, user: Slot, target: Slot, phase?: 'charge' | 'release'): Promise<void> {
    return this.animation.playMove(move, this.stage.refsFor(user, target), phase);
  }

  hitFlash(slot: Slot, move: Move): Promise<void> {
    return this.animation.playHitFlash(this.sprite(slot), typeColor(move.type));
  }

  dodge(slot: Slot): Promise<void> {
    return this.animation.playDodge(this.sprite(slot));
  }

  blownAway(slot: Slot): Promise<void> {
    const away = slot.side === 'opponent' ? 1 : -1; // off its own screen edge
    return this.animation.playBlownAway(this.sprite(slot), away);
  }

  protect(move: Move, user: Slot, foe: Slot): Promise<void> {
    // Detect & co. have a hand-made animation; the rest get the shield bubble.
    if (this.animation.hasCustomAnimation(move)) return this.playMove(move, user, foe);
    return this.shield(user, PROTECT_COLOR[move.showdownId] ?? SHIELD_COLOR);
  }

  async guard(move: Move, slots: Slot[]): Promise<void> {
    const color = GUARD_COLOR[move.showdownId] ?? SHIELD_COLOR;
    await Promise.all(slots.map((slot) => this.shield(slot, color)));
  }

  blocked(slot: Slot): Promise<void> {
    return this.shield(slot, SHIELD_COLOR);
  }

  async useItem(itemId: string, slot: Slot | null): Promise<void> {
    if (bagItem(itemId)?.effect.kind === 'revive') this.audio.playItemRevive();
    else this.audio.playItemUse();
    if (slot) {
      await this.animation.playItemUse(this.sprite(slot), this.stage.fxEl, this.stage.fieldEl, bagItemIconPath(itemId));
    }
  }

  substitute(slot: Slot, swap: () => void): Promise<void> {
    return this.animation.playSubstitute(this.sprite(slot), this.stage.fxEl, this.stage.fieldEl, swap);
  }

  substituteFade(slot: Slot, swap: () => void): Promise<void> {
    return this.animation.playSubstituteFade(this.sprite(slot), this.stage.fxEl, this.stage.fieldEl, swap);
  }

  hide(slots: Slot[]): void {
    for (const slot of slots) this.sprite(slot).style.opacity = '0';
  }

  async prepareSendOut(slot: Slot): Promise<void> {
    const el = this.sprite(slot);
    el.getAnimations?.().forEach((a) => a.cancel());
    el.style.opacity = '0';
    el.style.transform = '';
    el.style.filter = '';
    await this.stage.wait(60); // let the sprite src rebind before it grows in
  }

  sendOut(slot: Slot): Promise<void> {
    return this.animation.playSendOut(this.sprite(slot), this.stage.fxEl, this.stage.fieldEl, slot.side);
  }

  recall(slot: Slot): Promise<void> {
    return this.animation.playRecall(this.sprite(slot), this.stage.fxEl, this.stage.fieldEl, slot.side);
  }

  faint(slot: Slot): Promise<void> {
    return this.animation.playFaint(this.sprite(slot));
  }

  private sprite(slot: Slot): HTMLElement {
    return this.stage.spriteEl(slot);
  }

  private shield(slot: Slot, color: string): Promise<void> {
    return this.animation.playShield(this.sprite(slot), this.stage.fxEl, this.stage.fieldEl, color);
  }
}
