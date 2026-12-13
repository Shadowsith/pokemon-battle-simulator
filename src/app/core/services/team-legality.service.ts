import { Injectable, inject } from '@angular/core';
import type { TeamPokemon } from '../models/team.model';
import type { DexSource } from '../multiplayer/dex-source';
import { validateTeam } from '../multiplayer/team-validation';
import type { TeamProblem } from '../multiplayer/team-validation';
import { DexDataService } from './dex-data.service';

/**
 * Strict online-legality checks in the app (plan online-server.md, W4-B): the
 * same strict validator the server runs, over the learnset table
 * `DexDataService` already caches. Used where teams are shown outside the
 * online lobby — the teams page (saved list and import results) and the cup
 * team pick. Problem texts are German, like the lobby's.
 */
@Injectable({ providedIn: 'root' })
export class TeamLegalityService {
  private readonly dexData = inject(DexDataService);
  private sourceP?: Promise<DexSource>;

  /** The learnset table as a `DexSource` (fetched once and cached). */
  dexSource(): Promise<DexSource> {
    return (this.sourceP ??= this.dexData.dexSource());
  }

  /** The strict validator's German problems for one team (empty = online-legal). */
  async problems(pokemon: TeamPokemon[]): Promise<TeamProblem[]> {
    const dex = await this.dexSource();
    const result = await validateTeam(pokemon, { strict: true, dex });
    return result.ok ? [] : result.problems;
  }
}
