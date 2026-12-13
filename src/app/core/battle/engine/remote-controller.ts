import { Move } from '../../models/move.model';
import { Side, Slot } from '../battle-format';
import { Command, CommandRequest, SideController } from './controller';
import { EngineCommand, WireAnswer, WireCommandRequest, WireRequest, refOf, slotFromRef } from './events';
import { Perspective } from './perspective';

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;
/** A request before it gets its id and sequence number. */
type RequestBody = DistributiveOmit<WireRequest, 'requestId' | 'afterSeq'>;

/**
 * A side played on another device (host side). Each question the engine asks
 * goes out as a {@link WireRequest}; the guest's answer comes back through
 * {@link receive}. Answers are only translated here: the engine validates
 * every command, and anything unusable falls back to its AI.
 */
export class RemoteController implements SideController {
  private pending: { requestId: string; request: WireRequest; resolve: (answer: WireAnswer) => void } | null = null;
  private asked = 0;
  private turnTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private readonly side: Side,
    private readonly send: (request: WireRequest) => void,
    /** The last event sent so far: the guest answers once it has played that far. */
    private readonly afterSeq: () => number,
    /** The guest gave up. */
    private readonly onForfeit: () => void,
    /** Optional turn timer in ms; on timeout the pending request resolves with an unusable answer, so the engine's fallback AI picks. */
    private readonly turnMs: number = 0,
  ) {}

  async chooseCommands(requests: CommandRequest[], announce: boolean): Promise<(Command | null)[]> {
    const answer = await this.ask({ kind: 'commands', announce, requests: requests.map(toWireRequest) });
    const cmds: (Command | null)[] = [];
    if (answer.kind !== 'commands') return cmds;
    for (const req of requests) cmds[req.slot.pos] = fromEngineCommand(answer.cmds[req.slot.pos] ?? null, req);
    return cmds;
  }

  async chooseReplacement(slot: Slot, options: number[]): Promise<number> {
    const answer = await this.ask({ kind: 'replacement', slot: refOf(slot), options });
    return answer.kind === 'pick' ? answer.partyIdx : -1;
  }

  async chooseBatonTaker(slot: Slot, options: number[]): Promise<number> {
    const answer = await this.ask({ kind: 'baton', slot: refOf(slot), options });
    return answer.kind === 'pick' ? answer.partyIdx : -1;
  }

  async choosePivotTaker(slot: Slot, options: number[]): Promise<number> {
    const answer = await this.ask({ kind: 'pivot', slot: refOf(slot), options });
    return answer.kind === 'pick' ? answer.partyIdx : -1;
  }

  /** True while the engine waits for the guest's answer ("Warte auf …"). */
  get waiting(): boolean {
    return this.pending !== null;
  }

  /** Ask again after the guest reconnected (same requestId, so a late answer still matches). */
  resendPending(): void {
    if (this.pending) this.send(this.pending.request);
  }

  /** The guest is gone for good: settle the open question with an unusable answer, so the engine's AI picks. */
  abandon(): void {
    const pending = this.pending;
    this.pending = null;
    this.clearTurnTimer();
    pending?.resolve(pending.request.kind === 'commands' ? { kind: 'commands', cmds: [] } : { kind: 'pick', partyIdx: -1 });
  }

  /** The guest's answer to request `requestId`; stale or unknown answers are ignored. */
  receive(requestId: string, answer: WireAnswer): void {
    const pending = this.pending;
    if (!pending || pending.requestId !== requestId) return;
    this.pending = null;
    this.clearTurnTimer();
    if (answer.kind === 'forfeit') {
      this.onForfeit();
      // Settle the open question too: the engine checks the phase right after and stops.
      pending.resolve({ kind: 'commands', cmds: [] });
    } else pending.resolve(answer);
  }

  private clearTurnTimer(): void {
    if (this.turnTimer) clearTimeout(this.turnTimer);
    this.turnTimer = null;
  }

  private ask(body: RequestBody): Promise<WireAnswer> {
    const requestId = `${this.side}-${++this.asked}`;
    const request = { ...body, requestId, afterSeq: this.afterSeq() } as WireRequest;
    return new Promise((resolve) => {
      this.pending = { requestId, request, resolve };
      this.send(request);
      if (this.turnMs > 0) {
        this.clearTurnTimer();
        this.turnTimer = setTimeout(() => {
          // Time is up: resolve with an empty answer, which the engine validates as unusable and answers with its AI.
          const pending = this.pending;
          if (pending && pending.requestId === requestId) {
            this.pending = null;
            pending.resolve({ kind: 'commands', cmds: [] });
          }
        }, this.turnMs);
      }
    });
  }
}

function toWireRequest(req: CommandRequest): WireCommandRequest {
  return {
    slot: refOf(req.slot),
    moves: req.moves.map((o) => ({ moveId: o.move.showdownId, pp: o.pp, locked: o.locked })),
    switches: req.switches,
    items: req.items.map((o) => ({ itemId: o.itemId, targets: o.targets })),
  };
}

/** A guest's command as an engine command, its move taken from what was offered (else null). */
function fromEngineCommand(cmd: EngineCommand | null, req: CommandRequest): Command | null {
  if (!cmd) return null;
  if (cmd.kind === 'switch') return { kind: 'switch', to: cmd.to };
  if (cmd.kind === 'item') {
    const offer = req.items.find((o) => o.itemId === cmd.itemId);
    if (!offer || !offer.targets.includes(cmd.target)) return null;
    return { kind: 'item', itemId: cmd.itemId, target: cmd.target, moveId: cmd.moveId };
  }
  const option = req.moves.find((o) => o.move.showdownId === cmd.moveId);
  if (!option) return null;
  return { kind: 'move', move: option.move, target: cmd.target ? slotFromRef(cmd.target) : null };
}

/**
 * The guest's side of a {@link WireRequest}: ask `controller` (the battle
 * menu) as if the question came from a local engine, seen from `view`, and
 * turn its decision into the answer for the host.
 */
export async function answerRequest(
  request: WireRequest,
  controller: SideController,
  view: Perspective,
  moveFor: (id: string) => Move | undefined,
): Promise<WireAnswer> {
  if (request.kind === 'commands') {
    const requests: CommandRequest[] = request.requests.map((r) => ({
      slot: view.ref(r.slot) ?? { side: 'player', pos: 0 },
      moves: r.moves.flatMap((o) => {
        const move = moveFor(o.moveId);
        return move ? [{ move, pp: o.pp, locked: o.locked }] : [];
      }),
      switches: r.switches,
      items: r.items,
    }));
    const chosen = await controller.chooseCommands(requests, request.announce);
    const cmds: (EngineCommand | null)[] = [];
    for (const r of requests) {
      const cmd = chosen[r.slot.pos] ?? null;
      cmds[r.slot.pos] = !cmd
        ? null
        : cmd.kind === 'switch'
          ? { kind: 'switch', to: cmd.to }
          : cmd.kind === 'item'
            ? { kind: 'item', itemId: cmd.itemId, target: cmd.target, moveId: cmd.moveId }
            : { kind: 'move', moveId: cmd.move.showdownId, target: cmd.target ? view.toRef(cmd.target) : null };
    }
    return { kind: 'commands', cmds };
  }
  const slot = view.ref(request.slot) ?? { side: 'player', pos: 0 };
  const partyIdx =
    request.kind === 'replacement'
      ? await controller.chooseReplacement(slot, request.options)
      : request.kind === 'pivot'
        ? await controller.choosePivotTaker(slot, request.options)
        : await controller.chooseBatonTaker(slot, request.options);
  return { kind: 'pick', partyIdx };
}
