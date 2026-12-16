import * as v from 'valibot';

/**
 * Shared bounded primitives for the client → server message schemas
 * (docs/multiplayer-server-concept.md, "Message schema"). Every string is
 * length-capped and every number is an integer with an upper bound, so a
 * hostile packet cannot smuggle an oversized value past decoding. The schemas
 * are structural only: legality (learnsets, abilities, items, natures) is
 * `validateTeam`'s job, not Valibot's.
 */

/** Envelope version field; the gateway checks it against PROTOCOL_VERSION. */
export const versionSchema = v.pipe(v.number(), v.integer(), v.maxValue(1_000_000));

/** A bounded string of at most `max` characters. */
export function boundedString(max: number) {
  return v.pipe(v.string(), v.maxLength(max));
}

/** A bounded integer in `[0, max]`. */
export function boundedIndex(max: number) {
  return v.pipe(v.number(), v.integer(), v.maxValue(max));
}

/** Battle format on the wire ('singles' | 'doubles'). */
export const battleFormatSchema = v.picklist(['singles', 'doubles']);

/** Online modes (protocol-online.ts, `OnlineMode`). */
export const onlineModeSchema = v.picklist(['pvp-1v1', 'pvp-2v2', 'coop']);

/**
 * A team as it travels in `setTeam` / `queueJoin`: structural only (array
 * ≤ 6, every string bounded); `validateTeam` checks legality afterwards.
 */
export const wireTeamSchema = v.pipe(
  v.array(
    v.object({
      speciesNum: boundedIndex(10_000),
      speciesId: boundedString(32),
      name: v.optional(boundedString(32)),
      types: v.optional(v.pipe(v.array(boundedString(16)), v.maxLength(4))),
      moves: v.optional(v.pipe(v.array(boundedString(32)), v.maxLength(8))),
      item: v.optional(v.nullable(boundedString(32))),
      nature: v.optional(boundedString(32)),
      ability: v.optional(boundedString(32))
    })
  ),
  v.maxLength(6)
);

/**
 * A battle slot on the wire ([po][01], see SlotRef in engine/events.ts).
 */
export const slotRefSchema = v.picklist(['p0', 'p1', 'o0', 'o1']);
