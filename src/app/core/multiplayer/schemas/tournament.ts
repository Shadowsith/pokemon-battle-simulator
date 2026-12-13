import * as v from 'valibot';
import { boundedIndex, versionSchema } from './common';

/** Tournament messages a client sends to the host (protocol.ts). */

export const tournamentFightSchema = v.object({
  v: versionSchema,
  t: v.literal('tournamentFight'),
  round: boundedIndex(16),
  index: boundedIndex(16)
});

export const tournamentReportSchema = v.object({
  v: versionSchema,
  t: v.literal('tournamentReport'),
  round: boundedIndex(16),
  index: boundedIndex(16),
  won: v.boolean()
});
