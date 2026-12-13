import * as v from 'valibot';
import { battleFormatSchema, onlineModeSchema, versionSchema, wireTeamSchema } from './common';

/** Random battle queue messages (protocol-online.ts). */

export const queueJoinSchema = v.object({
  v: versionSchema,
  t: v.literal('queueJoin'),
  mode: onlineModeSchema,
  format: battleFormatSchema,
  team: wireTeamSchema
});

export const queueLeaveSchema = v.object({
  v: versionSchema,
  t: v.literal('queueLeave')
});
