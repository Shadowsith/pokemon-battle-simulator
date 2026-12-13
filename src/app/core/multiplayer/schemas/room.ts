import * as v from 'valibot';
import { battleFormatSchema, boundedString, onlineModeSchema, versionSchema } from './common';

/** Room messages (protocol-online.ts): create, join (reattach) and close. */

export const createRoomSchema = v.object({
  v: versionSchema,
  t: v.literal('createRoom'),
  mode: onlineModeSchema,
  format: battleFormatSchema,
  visibility: v.picklist(['public', 'private'])
});

export const joinRoomSchema = v.object({
  v: versionSchema,
  t: v.literal('joinRoom'),
  code: boundedString(16),
  resumeToken: v.optional(boundedString(128))
});

export const closeRoomSchema = v.object({
  v: versionSchema,
  t: v.literal('closeRoom'),
  code: boundedString(16)
});
