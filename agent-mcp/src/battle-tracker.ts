/**
 * One battle as an agent sees it: applies the host's events and snapshots
 * through the seat's {@link Perspective} into a {@link BattleView} (the same
 * data the app's battle screen mirrors), keeps the battle log as text, and
 * turns the open {@link WireRequest} into readable options and an agent's
 * choice back into the {@link WireAnswer} the room expects.
 */

import type { Side, SlotPos } from '../../src/app/core/battle/battle-format';
import {
  slotFromRef,
  type BattleEvent,
  type BattleView,
  type EngineConfig,
  type EngineCommand,
  type ViewPatch,
  type WireAnswer,
  type WireRequest,
} from '../../src/app/core/battle/engine/events';
import { Perspective } from '../../src/app/core/battle/engine/perspective';
import type { BattlePokemon } from '../../src/app/core/models/pokemon.model';
import type { LogText } from './log-text';
import type { MoveInfo, TeamBuilder } from './team-builder';

/** How many log lines the tracker keeps (the agent reads the newest). */
const LOG_LIMIT = 300;

/** One command an agent picks for one of its positions. */
export type AgentAction =
  | { type: 'move'; move: string; target?: string }
  | { type: 'switch'; to: number };

/** What an agent decides for the open request. */
export interface AgentChoice {
  /** Commands per own position, in the order the request lists them. */
  actions?: AgentAction[];
  /** A replacement / Baton Pass / pivot pick: the party index to send in. */
  switchTo?: number;
  /** Give up the battle. */
  forfeit?: boolean;
}

export class BattleTracker {
  readonly mySide: Side;
  private readonly perspective: Perspective;
  private view: Partial<BattleView> = {};
  private readonly log: { seq: number; text: string }[] = [];
  private lastSeq = 0;
  private request: WireRequest | null = null;
  /** The answered request ids (a re-sent request is answered with the stored answer). */
  private readonly answered = new Map<string, WireAnswer>();
  private requestWaiters: (() => void)[] = [];

  constructor(
    readonly config: EngineConfig,
    readonly mySeat: number,
    private readonly text: LogText,
    private readonly teams: TeamBuilder,
  ) {
    const me = config.seats.find((s) => s.seat === mySeat);
    this.mySide = me?.side ?? 'player';
    const other = config.seats.find((s) => s.seat !== mySeat && s.side !== this.mySide);
    const partner = config.seats.find((s) => s.seat !== mySeat && s.side === this.mySide && !s.npc);
    this.perspective = new Perspective(
      this.mySide,
      () => other?.name ?? config.npc?.name ?? config.npc?.avatarId ?? 'Gegner',
      partner ? () => partner.name : null,
    );
  }

  // --- input from the room ------------------------------------------------------

  pushEvents(events: readonly BattleEvent[]): void {
    for (const event of events) {
      if (event.seq <= this.lastSeq) continue;
      this.lastSeq = event.seq;
      if (event.patch) this.apply(event.seq, event.patch);
      if (event.swap) this.apply(event.seq, event.swap);
    }
    this.wake();
  }

  /** A reconnect snapshot: the full view at `seq`. */
  reset(view: BattleView, seq: number): void {
    this.view = { ...this.perspective.view(view) };
    this.lastSeq = Math.max(this.lastSeq, seq);
    this.wake();
  }

  setRequest(request: WireRequest): void {
    this.request = request;
    this.wake();
  }

  /** The seq of the last applied event (the client acks it). */
  get seq(): number {
    return this.lastSeq;
  }

  // --- state for the agent ----------------------------------------------------------

  get finished(): boolean {
    return this.view.phase === 'result' || this.view.outcome != null;
  }

  /** The open request, if it still waits for an answer. */
  get pending(): WireRequest | null {
    if (!this.request || this.answered.has(this.request.requestId) || this.finished) return null;
    return this.request;
  }

  /** The stored answer of an already answered request (re-sent after a reconnect). */
  answerOf(requestId: string): WireAnswer | undefined {
    return this.answered.get(requestId);
  }

  /** Resolves once a request is open, the battle ended, or `timeoutMs` passed. */
  waitForTurn(timeoutMs: number): Promise<void> {
    if (this.pending || this.finished) return Promise.resolve();
    return new Promise((resolve) => {
      const done = () => {
        clearTimeout(timer);
        resolve();
      };
      const timer = setTimeout(() => {
        this.requestWaiters = this.requestWaiters.filter((w) => w !== check);
        resolve();
      }, timeoutMs);
      const check = () => {
        if (this.pending || this.finished) {
          this.requestWaiters = this.requestWaiters.filter((w) => w !== check);
          done();
        }
      };
      this.requestWaiters.push(check);
    });
  }

  /** The newest `count` log lines (oldest first). */
  recentLog(count = 20): string[] {
    return this.log.slice(-count).map((l) => l.text);
  }

  /** Log lines after `seq` (for "what happened since my last move"). */
  logSince(seq: number): string[] {
    return this.log.filter((l) => l.seq > seq).map((l) => l.text);
  }

  /** The whole battle state for the agent, from its own side. */
  describe(): Record<string, unknown> {
    const v = this.view;
    const mineActive = v.activePlayer ?? [];
    const foeActive = v.activeOpponent ?? [];
    return {
      format: this.config.format,
      mode: this.config.mode,
      phase: v.phase ?? 'intro',
      outcome: v.outcome ?? null,
      you: { seat: this.mySeat, side: this.mySide, name: this.config.seats.find((s) => s.seat === this.mySeat)?.name },
      opponents: this.config.seats
        .filter((s) => s.side !== this.mySide)
        .map((s) => s.name)
        .concat(this.config.npc ? [this.config.npc.name ?? this.config.npc.avatarId] : []),
      yourTeam: (v.playerTeam ?? []).map((mon, idx) => this.monState(mon, idx, mineActive, true)),
      opponentTeam: (v.opponentTeam ?? []).map((mon, idx) => this.monState(mon, idx, foeActive, false)),
      field: {
        weather: v.weather ?? null,
        terrain: v.terrain ?? null,
        trickRoom: v.trickRoom ?? null,
        tailwind: v.tailwind ?? null,
        yourSide: v.playerConditions ?? null,
        opponentSide: v.opponentConditions ?? null,
        substitutes: v.substitutes ?? {},
        taunts: v.taunts ?? {},
        leechSeed: v.leechSeed ?? {},
        perishSong: v.perishSong ?? {},
      },
      bag: v.bags ?? {},
    };
  }

  /** The open request as options an agent can pick from; null when nothing is asked. */
  describeRequest(): Record<string, unknown> | null {
    const request = this.pending;
    if (!request) return null;
    const team = this.view.playerTeam ?? [];
    const monLabel = (idx: number) => {
      const mon = team[idx];
      return mon ? `${idx}: ${this.text.species(mon.dexId, mon.name)} (${mon.currentHp}/${mon.maxHp} HP)` : String(idx);
    };
    if (request.kind !== 'commands') {
      return {
        kind: request.kind,
        question:
          request.kind === 'replacement'
            ? 'A Pokémon fainted: pick the party member to send in.'
            : request.kind === 'baton'
              ? 'Baton Pass: pick the party member that takes over.'
              : 'Pick the party member to switch in.',
        slot: this.viewerRef(request.slot),
        options: request.options.map((idx) => ({ switchTo: idx, pokemon: monLabel(idx) })),
        answerWith: '{ "switchTo": <party index> }',
      };
    }
    return {
      kind: 'commands',
      positions: request.requests.map((r) => {
        const slot = slotFromRef(r.slot);
        const viewerSlot = this.viewerRef(r.slot);
        const pos = slot?.pos ?? 0;
        const activeIdx = (this.view.activePlayer ?? [])[pos];
        const active = activeIdx !== undefined ? team[activeIdx] : undefined;
        return {
          slot: viewerSlot,
          pokemon: active ? this.text.species(active.dexId, active.name) : null,
          moves: r.moves.map((option) => {
            const info: MoveInfo | null = this.teams.moveInfo(option.moveId);
            return {
              move: option.moveId,
              name: this.text.move(option.moveId, info?.name),
              type: info?.type,
              category: info?.category,
              power: info?.power,
              accuracy: info?.accuracy,
              priority: info?.priority,
              target: info?.target,
              pp: option.pp,
              disabled: option.locked ? this.text.t(option.locked) : null,
            };
          }),
          switches: r.switches.map((idx) => ({ to: idx, pokemon: monLabel(idx) })),
        };
      }),
      targets:
        this.config.format === 'doubles'
          ? 'Optional per move: "o0" / "o1" = the opponents\' left / right slot, "p0" / "p1" = your side. Omit to let the move pick its default target.'
          : 'Singles: no target needed.',
      answerWith:
        '{ "actions": [ { "type": "move", "move": "<move id>", "target"?: "o0" } | { "type": "switch", "to": <party index> } ] } — one action per position, in order.',
    };
  }

  // --- answering ------------------------------------------------------------------------

  /**
   * Checks an agent's choice against the open request and returns the wire
   * answer, or an error text the agent can act on.
   */
  answer(choice: AgentChoice): { ok: true; requestId: string; answer: WireAnswer } | { ok: false; error: string } {
    const request = this.pending;
    if (!request) return { ok: false, error: 'Nothing to decide right now (no open request).' };
    if (choice.forfeit) return this.store(request, { kind: 'forfeit' });
    if (request.kind !== 'commands') {
      if (choice.switchTo === undefined) return { ok: false, error: 'This request needs "switchTo" (a party index).' };
      if (!request.options.includes(choice.switchTo)) {
        return { ok: false, error: `switchTo must be one of ${request.options.join(', ')}.` };
      }
      return this.store(request, { kind: 'pick', partyIdx: choice.switchTo });
    }
    const actions = choice.actions ?? [];
    if (actions.length !== request.requests.length) {
      return { ok: false, error: `Send exactly ${request.requests.length} action(s), one per position.` };
    }
    const cmds: (EngineCommand | null)[] = [];
    for (const [i, r] of request.requests.entries()) {
      const action = actions[i]!;
      const pos = (slotFromRef(r.slot)?.pos ?? 0) as SlotPos;
      if (action.type === 'switch') {
        if (!r.switches.includes(action.to)) {
          return { ok: false, error: `Position ${i + 1}: can switch to ${r.switches.join(', ') || 'nobody'}, not ${action.to}.` };
        }
        if (cmds.some((c) => c?.kind === 'switch' && c.to === action.to)) {
          return { ok: false, error: `Party member ${action.to} cannot switch in twice.` };
        }
        cmds[pos] = { kind: 'switch', to: action.to };
        continue;
      }
      const moveId = action.move.toLowerCase().replace(/[^a-z0-9]/g, '');
      const option = r.moves.find((m) => m.moveId === moveId);
      if (!option) {
        return { ok: false, error: `Position ${i + 1}: "${action.move}" is not one of ${r.moves.map((m) => m.moveId).join(', ')}.` };
      }
      if (option.locked) return { ok: false, error: `Position ${i + 1}: ${moveId} cannot be used now (${this.text.t(option.locked)}).` };
      let target: string | null = null;
      if (action.target) {
        const viewerSlot = slotFromRef(action.target);
        if (!viewerSlot) return { ok: false, error: `Target "${action.target}" must be o0, o1, p0 or p1.` };
        target = this.perspective.toRef(viewerSlot);
      }
      cmds[pos] = { kind: 'move', moveId, target };
    }
    return this.store(request, { kind: 'commands', cmds });
  }

  // --- internals ------------------------------------------------------------------------------

  private store(request: WireRequest, answer: WireAnswer): { ok: true; requestId: string; answer: WireAnswer } {
    this.answered.set(request.requestId, answer);
    return { ok: true, requestId: request.requestId, answer };
  }

  private apply(seq: number, patch: ViewPatch): void {
    const seen = this.perspective.view(patch);
    Object.assign(this.view, seen);
    if (seen.log) {
      const text = this.text.render(seen.log);
      if (text) {
        this.log.push({ seq, text });
        if (this.log.length > LOG_LIMIT) this.log.splice(0, this.log.length - LOG_LIMIT);
      }
    }
  }

  /** An engine slot ref as this seat sees it ("p0" = own left). */
  private viewerRef(ref: string): string {
    const slot = this.perspective.ref(ref);
    return slot ? `${slot.side === 'player' ? 'p' : 'o'}${slot.pos}` : ref;
  }

  private monState(mon: BattlePokemon, idx: number, active: number[], own: boolean): Record<string, unknown> {
    const activeSlot = active.indexOf(idx);
    const boosts = Object.fromEntries(Object.entries(mon.boosts ?? {}).filter(([, n]) => n !== 0));
    const showItem = own || mon.itemRevealed;
    const showAbility = own || mon.abilityRevealed;
    return {
      index: idx,
      species: this.text.species(mon.dexId, mon.name),
      dexId: mon.dexId,
      types: mon.types,
      hp: `${mon.currentHp}/${mon.maxHp}`,
      hpPercent: mon.maxHp > 0 ? Math.round((mon.currentHp / mon.maxHp) * 100) : 0,
      fainted: mon.currentHp <= 0,
      active: activeSlot >= 0 ? `${own ? 'p' : 'o'}${activeSlot}` : null,
      status: mon.status?.major ?? null,
      confused: (mon.status?.confusionTurns ?? 0) > 0,
      ...(Object.keys(boosts).length ? { boosts } : {}),
      ...(showItem && mon.item ? { item: this.text.item(mon.item) } : {}),
      ...(showAbility && mon.ability ? { ability: this.text.ability(mon.ability) } : {}),
      ...(own ? { moves: this.ownMoves(idx) } : {}),
    };
  }

  /** The moves of an own party member, from the seat's start team (PP live from the request). */
  private ownMoves(idx: number): string[] | undefined {
    // Only a 1 vs 1 seat owns its whole side; a shared side's party order is the engine's.
    const ownSeats = this.config.seats.filter((s) => s.side === this.mySide && !s.npc);
    if (ownSeats.length !== 1) return undefined;
    return this.config.teams[this.mySeat]?.[idx]?.moves;
  }

  private wake(): void {
    for (const waiter of [...this.requestWaiters]) waiter();
  }
}
