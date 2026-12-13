import * as v from 'valibot';
import { boundedIndex, boundedString, slotRefSchema, versionSchema, wireTeamSchema } from './common';

/**
 * Battle-flow messages a client sends to the host (protocol.ts):
 * setTeam, ready, rematch, toLobby, command, ack, pong and leave.
 */

/** `setTeam`: the team is structural only (see common.ts); validateTeam checks legality. */
export const setTeamSchema = v.object({
  v: versionSchema,
  t: v.literal('setTeam'),
  team: wireTeamSchema
});

export const readySchema = v.object({
  v: versionSchema,
  t: v.literal('ready'),
  on: v.boolean()
});

export const rematchSchema = v.object({
  v: versionSchema,
  t: v.literal('rematch'),
  on: v.boolean()
});

export const toLobbySchema = v.object({
  v: versionSchema,
  t: v.literal('toLobby')
});

/** One engine command inside a `command` answer. */
const engineCommandSchema = v.variant('kind', [
  v.object({
    kind: v.literal('move'),
    moveId: boundedString(32),
    target: v.nullable(slotRefSchema)
  }),
  v.object({
    kind: v.literal('switch'),
    to: boundedIndex(5)
  }),
  v.object({
    kind: v.literal('item'),
    itemId: boundedString(32),
    target: boundedIndex(5),
    moveId: v.optional(boundedString(32))
  })
]);

/** The answer to a request (WireAnswer in engine/events.ts). */
export const answerSchema = v.variant('kind', [
  v.object({
    kind: v.literal('commands'),
    cmds: v.pipe(v.array(v.nullable(engineCommandSchema)), v.maxLength(4))
  }),
  v.object({
    kind: v.literal('pick'),
    partyIdx: boundedIndex(5)
  }),
  v.object({
    kind: v.literal('forfeit')
  })
]);

export const commandSchema = v.object({
  v: versionSchema,
  t: v.literal('command'),
  battle: v.optional(boundedString(32)),
  requestId: boundedString(64),
  answer: answerSchema
});

export const ackSchema = v.object({
  v: versionSchema,
  t: v.literal('ack'),
  battle: v.optional(boundedString(32)),
  seq: boundedIndex(1_000_000_000)
});

export const pongSchema = v.object({
  v: versionSchema,
  t: v.literal('pong')
});

export const leaveSchema = v.object({
  v: versionSchema,
  t: v.literal('leave')
});
