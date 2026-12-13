import * as v from 'valibot';
import { boundedIndex, boundedString, versionSchema } from './common';

/** Minigame messages a client sends to the host (protocol.ts). */

export const mgPickSchema = v.object({
  v: versionSchema,
  t: v.literal('mgPick'),
  species: boundedIndex(10_000)
});

export const mgInputSchema = v.object({
  v: versionSchema,
  t: v.literal('mgInput'),
  inputs: v.pipe(
    v.array(
      v.object({
        button: boundedString(16),
        kind: v.picklist(['down', 'up'])
      })
    ),
    v.maxLength(64)
  )
});
