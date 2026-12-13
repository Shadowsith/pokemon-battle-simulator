import * as v from 'valibot';
import { boundedString, versionSchema } from './common';

/**
 * Online lobby messages (protocol-online.ts): subscribe / unsubscribe and
 * the profile change.
 */

export const enterLobbySchema = v.object({
  v: versionSchema,
  t: v.literal('enterLobby')
});

export const leaveLobbySchema = v.object({
  v: versionSchema,
  t: v.literal('leaveLobby')
});

export const setProfileSchema = v.object({
  v: versionSchema,
  t: v.literal('setProfile'),
  name: boundedString(32),
  avatarId: boundedString(64)
});
