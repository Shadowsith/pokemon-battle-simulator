import { Injectable, computed, inject, signal } from '@angular/core';
import { germanSpeciesName } from '../models/species-names.de';
import { MOVES_PER_POKEMON, type TeamPokemon } from '../models/team.model';
import { DexDataService } from './dex-data.service';
import { NpcTeamOptions, NpcTeamService } from './npc-team.service';
import { TeamService } from './team.service';

/**
 * Rolls player teams ("Zufallsteam"): the NPC roll with a nature and a fitting
 * ability per member and the player's move count, mapped to team slots. Seeds
 * the default team on a fresh install and re-rolls a random team on request.
 */
@Injectable({ providedIn: 'root' })
export class RandomTeamService {
  private readonly npcTeam = inject(NpcTeamService);
  private readonly dexData = inject(DexDataService);
  private readonly teams = inject(TeamService);
  /** Rolls in flight. */
  private readonly pending = signal(0);
  private defaultP?: Promise<void>;

  /** True while a team is being rolled (busy state for the UI). */
  readonly rolling = computed(() => this.pending() > 0);

  /**
   * Up to `size` rolled Pokémon under `spec` (fewer when the pool runs dry).
   * Natures, abilities and the player's move count are always applied.
   */
  async roll(spec: NpcTeamOptions = {}, size = 6): Promise<TeamPokemon[]> {
    const [rolled, species] = await Promise.all([
      this.npcTeam.generate(size, {
        ...spec,
        randomNatures: true,
        rollAbilities: true,
        movesPerMon: MOVES_PER_POKEMON,
      }),
      this.dexData.species(),
    ]);
    const byNum = new Map(species.map((s) => [s.num, s] as const));
    return rolled.map((p) => {
      const s = byNum.get(p.dexId);
      return {
        speciesNum: p.dexId,
        speciesId: s?.id ?? '',
        name: germanSpeciesName(p.dexId, s?.name ?? p.name),
        types: [...p.types],
        moves: p.moves.map((m) => m.showdownId),
        item: p.item,
        nature: p.nature,
        ...(p.ability ? { ability: p.ability } : {}),
      };
    });
  }

  /** Rolls a full team and saves it as a new "Zufallsteam". Returns its id. */
  async createRandomTeam(): Promise<string> {
    const pokemon = await this.busy(() => this.roll());
    if (!pokemon.length) throw new Error('random team roll yielded no Pokémon');
    return this.teams.createRandomTeam(pokemon);
  }

  /** New Pokémon for a random team; no-op for an ordinary (edited) team. */
  async reroll(teamId: string): Promise<void> {
    if (!this.teams.isRandom(teamId)) return;
    const pokemon = await this.busy(() => this.roll());
    if (pokemon.length && this.teams.isRandom(teamId)) this.teams.rerollTeam(teamId, pokemon);
  }

  /** Fresh install (no saved teams): seed one active Zufallsteam. Runs once at a time; never throws. */
  ensureDefault(): Promise<void> {
    return (this.defaultP ??= this.seedDefault().finally(() => (this.defaultP = undefined)));
  }

  private async seedDefault(): Promise<void> {
    if (this.teams.teams().length) return;
    try {
      const pokemon = await this.busy(() => this.roll());
      // Another path may have created a team while we rolled.
      if (pokemon.length && !this.teams.teams().length) this.teams.createRandomTeam(pokemon);
    } catch (e) {
      console.error('default random team failed', e);
    }
  }

  private async busy<T>(work: () => Promise<T>): Promise<T> {
    this.pending.update((n) => n + 1);
    try {
      return await work();
    } finally {
      this.pending.update((n) => n - 1);
    }
  }
}
