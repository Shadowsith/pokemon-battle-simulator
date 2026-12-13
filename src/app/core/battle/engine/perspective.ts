import { Side, Slot, otherSide, slotKey } from '../battle-format';
import { L, LogLine, LogParam } from '../log-line';
import { SlotRef, ViewPatch, refOf, slotFromRef } from './events';

/** A single keyed log line, as the seat rewrites see it (never a join). */
export type SeatedLine = Extract<LogLine, { key: string }>;

/**
 * Log lines told from one side's point of view, and their counterpart for
 * the other side (the engine always writes from the host's side).
 */
const MIRRORED_LINES: Record<string, (params: Record<string, LogParam>, npc: string) => LogLine> = {
  'battle.log.goPlayer': (p, npc) => L('battle.log.sendOutNpc', { npc, names: p['names'] }),
  'battle.log.goAlone': (p, npc) => L('battle.log.sendOutNpc', { npc, names: p['name'] }),
  'battle.log.sendOutNpc': (p) => L('battle.log.goPlayer', { names: p['names'] }),
  'battle.log.npcFainted': () => L('battle.log.teamFainted'),
  'battle.log.teamFainted': (_p, npc) => L('battle.log.npcFainted', { npc }),
  'battle.log.forfeit': (_p, npc) => L('battle.log.forfeitOther', { npc }),
  'battle.log.forfeitOther': () => L('battle.log.forfeit'),
  'battle.log.teamPlayer': () => L('battle.log.teamOpponent'),
  'battle.log.teamOpponent': () => L('battle.log.teamPlayer'),
  'battle.log.bag.useSelf': (p, npc) => L('battle.log.bag.useNpc', { npc, item: p['item'] }),
  'battle.log.bag.useNpc': (p) => L('battle.log.bag.useSelf', { item: p['item'] }),
};

/**
 * Lines bound to a trainer rather than a side: in a multi battle the partner
 * stands on the same side, so "Du hast aufgegeben." is told as "X hat aufgegeben." there.
 */
const PARTNER_LINES: Record<string, (params: Record<string, LogParam>, partner: string) => LogLine> = {
  'battle.log.forfeit': (_p, partner) => L('battle.log.forfeitOther', { npc: partner }),
  'battle.log.forfeitOther': () => L('battle.log.forfeit'),
};

/**
 * The battle seen from `side` of the host engine. A guest standing on the
 * engine's `opponent` side sees everything mirrored: its own party at the
 * bottom (`player`), the host's at the top, "you won" when the host lost.
 * Mirroring is its own inverse, so the same perspective turns the guest's
 * slots back into engine slots.
 */
export class Perspective {
  private readonly mirrored: boolean;

  /**
   * `opponentName`: the trainer on the other side, as this viewer calls them.
   * `partnerName`: a multi battle's partner on the viewer's own side (coop guest),
   * whose trainer-bound lines (a forfeit) are told from the viewer's seat.
   */
  constructor(
    side: Side,
    private readonly opponentName: () => string,
    private readonly partnerName: (() => string) | null = null,
  ) {
    this.mirrored = side === 'opponent';
  }

  side(side: Side): Side {
    return this.mirrored ? otherSide(side) : side;
  }

  slot(slot: Slot): Slot {
    return { side: this.side(slot.side), pos: slot.pos };
  }

  /** An engine slot ref seen from here (or back); null for a malformed ref. */
  ref(ref: SlotRef): Slot | null {
    const slot = slotFromRef(ref);
    return slot && this.slot(slot);
  }

  /** A slot seen from here as the engine's slot ref. */
  toRef(slot: Slot): SlotRef {
    return refOf(this.slot(slot));
  }

  view(patch: ViewPatch): ViewPatch {
    if (!this.mirrored) {
      return this.partnerName && patch.log ? { ...patch, log: this.line(patch.log) } : patch;
    }
    const out: ViewPatch = { ...patch };
    const swap = <K extends keyof ViewPatch>(a: K, b: K) => {
      delete out[a];
      delete out[b];
      if (patch[b] !== undefined) out[a] = patch[b];
      if (patch[a] !== undefined) out[b] = patch[a];
    };
    swap('playerTeam', 'opponentTeam');
    swap('activePlayer', 'activeOpponent');
    swap('playerConditions', 'opponentConditions');
    if (patch.tailwind !== undefined) {
      out.tailwind = { player: patch.tailwind.opponent, opponent: patch.tailwind.player };
    }
    if (patch.outcome) out.outcome = patch.outcome === 'win' ? 'loss' : 'win';
    if (patch.log !== undefined) out.log = patch.log && this.line(patch.log);
    if (patch.substitutes) {
      out.substitutes = Object.fromEntries(
        Object.entries(patch.substitutes).map(([key, hp]) => {
          const slot = slotFromRef(key);
          return [slot ? slotKey(this.slot(slot)) : key, hp];
        }),
      );
    }
    // Per-slot volatiles mirror by slot key; the trapper map also swaps the
    // side inside each value.
    if (patch.taunts) {
      out.taunts = this.mirrorKeyedMap(patch.taunts, (v) => v);
    }
    if (patch.leechSeed) {
      out.leechSeed = this.mirrorKeyedMap(patch.leechSeed, (v) => (slotFromRef(v) ? slotKey(this.slot(slotFromRef(v)!)) : v));
    }
    if (patch.perishSong) {
      out.perishSong = this.mirrorKeyedMap(patch.perishSong, (v) => v);
    }
    if (patch.trappers) {
      out.trappers = this.mirrorKeyedMap(patch.trappers, (v) => ({
        ...v,
        side: this.side(v.side),
      }));
    }
    if (patch.bags) {
      out.bags = Object.fromEntries(
        Object.entries(patch.bags).map(([key, counts]) => {
          const slot = slotFromRef(key);
          return [slot ? refOf(this.slot(slot)) : key, counts];
        }),
      );
    }
    return out;
  }

  line(line: LogLine): LogLine {
    if ('join' in line) return { join: line.join.map((l) => this.line(l)) };
    // The seat never produces a join, so the rewrites see a keyed line.
    const seated = this.seat(line) as SeatedLine;
    return this.walk(this.reline(seated));
  }

  /** One log line with a key (a join never reaches the seat rewrites). */
  private seat(line: SeatedLine): LogLine {
    if (!this.mirrored && !this.partnerName) return line;
    const params = line.params ?? {};
    if (!this.mirrored) {
      const partner = PARTNER_LINES[line.key];
      return partner ? partner(params, this.partnerName!()) : line;
    }
    const mirror = MIRRORED_LINES[line.key];
    return mirror ? mirror(params, this.opponentName()) : line;
  }

  /** A subclass's rewrite of a line already told from this seat. */
  protected reline(line: SeatedLine): LogLine {
    return line;
  }

  /** Nested lines inside the params are told from this seat too. */
  private walk(line: LogLine): LogLine {
    if ('join' in line || !line.params) return line;
    return {
      key: line.key,
      params: Object.fromEntries(Object.entries(line.params).map(([k, v]) => [k, this.param(v)])),
    };
  }

  private param(p: LogParam): LogParam {
    if (typeof p !== 'object') return p;
    if ('list' in p) return { list: p.list.map((x) => this.param(x)) };
    if ('key' in p || 'join' in p) return this.line(p);
    return p;
  }

  /** A per-slot map mirrored to this viewer's side (keys, and values via `value`). */
  private mirrorKeyedMap<V>(map: Record<string, V>, value: (v: V) => V): Record<string, V> {
    return Object.fromEntries(
      Object.entries(map).map(([key, v]) => {
        const slot = slotFromRef(key);
        return [slot ? slotKey(this.slot(slot)) : key, value(v)];
      }),
    );
  }
}
