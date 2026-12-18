import * as v from 'valibot';
import { boundedIndex, boundedString, versionSchema } from './common';

/**
 * `hello.ai` (protocol-online.ts, `AiPlayer`): an AI agent must say which
 * model it is. Trimmed and bounded here; the server cleans it once more and
 * appends " (AI)" to the display name.
 */
export const aiPlayerSchema = v.object({
  model: v.pipe(v.string(), v.trim(), v.minLength(2), v.maxLength(48))
});

/** `hello` (protocol.ts): the first message of every connection. */
export const helloSchema = v.object({
  v: versionSchema,
  t: v.literal('hello'),
  protocol: boundedIndex(1_000_000),
  appVersion: boundedString(32),
  name: boundedString(32),
  avatarId: boundedString(64),
  clientId: v.optional(boundedString(64)),
  ai: v.optional(aiPlayerSchema),
  /** Session JWT of a signed-in account; verified by the server. */
  sessionToken: v.optional(boundedString(1024))
});
