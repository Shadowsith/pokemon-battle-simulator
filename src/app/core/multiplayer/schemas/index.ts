import * as v from 'valibot';
import type { ClientMessage } from '../protocol';
import { ackSchema, commandSchema, leaveSchema, pongSchema, readySchema, rematchSchema, setTeamSchema, toLobbySchema } from './battle';
import { helloSchema } from './hello';
import { enterLobbySchema, leaveLobbySchema, setProfileSchema } from './lobby';
import { mgInputSchema, mgPickSchema } from './minigame';
import { closeRoomSchema, createRoomSchema, joinRoomSchema } from './room';
import { queueJoinSchema, queueLeaveSchema } from './queue';
import { tournamentFightSchema, tournamentReportSchema } from './tournament';

export * from './common';
export * from './battle';
export * from './hello';
export * from './lobby';
export * from './minigame';
export * from './queue';
export * from './room';
export * from './tournament';

/**
 * Every client → server message of the protocol in one discriminated schema
 * (variant on `t`). `v.object` drops unknown keys, so extras — including
 * `__proto__` and `constructor` — never reach the parsed output; only this
 * fresh object travels on (docs/multiplayer-server-concept.md, layer 4).
 */
export const clientMessageSchema = v.variant('t', [
  helloSchema,
  setTeamSchema,
  readySchema,
  rematchSchema,
  toLobbySchema,
  commandSchema,
  ackSchema,
  pongSchema,
  leaveSchema,
  tournamentFightSchema,
  tournamentReportSchema,
  mgPickSchema,
  mgInputSchema,
  enterLobbySchema,
  leaveLobbySchema,
  setProfileSchema,
  queueJoinSchema,
  queueLeaveSchema,
  createRoomSchema,
  joinRoomSchema,
  closeRoomSchema
]);

/** Parse one decoded object as a client message; failures never throw. */
export function parseClientMessage(obj: unknown): { ok: true; msg: ClientMessage } | { ok: false; error: string } {
  const result = v.safeParse(clientMessageSchema, obj);
  if (result.success) {
    return { ok: true, msg: result.output as ClientMessage };
  }
  const error = result.issues
    .map((issue) => {
      const path = issue.path?.map((p) => String(p.key)).join('.');
      return path ? `${path}: ${issue.message}` : issue.message;
    })
    .join('; ');
  return { ok: false, error };
}
