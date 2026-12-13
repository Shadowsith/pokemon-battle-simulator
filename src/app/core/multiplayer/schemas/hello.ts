import * as v from 'valibot';
import { boundedIndex, boundedString, versionSchema } from './common';

/** `hello` (protocol.ts): the first message of every connection. */
export const helloSchema = v.object({
  v: versionSchema,
  t: v.literal('hello'),
  protocol: boundedIndex(1_000_000),
  appVersion: boundedString(32),
  name: boundedString(32),
  avatarId: boundedString(64),
  clientId: v.optional(boundedString(64))
});
