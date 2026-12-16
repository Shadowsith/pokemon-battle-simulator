/**
 * Team help for agents: resolves species / moves / items by English or
 * German name or id, lists legal moves with their data, rolls a random legal
 * team, and validates a team exactly like the server does
 * (`validateTeam(raw, { strict: true, dex })` against `learnsets-gen6.json`),
 * so an agent learns about a bad team before the room rejects it.
 */

import { readFileSync } from 'node:fs';
import { randomInt } from 'node:crypto';
import { Dex } from '@pkmn/sim';
import { MOVE_DEX } from '../../src/app/core/battle/move-dex';
import { tableDexSource, type DexSource } from '../../src/app/core/multiplayer/dex-source';
import { validateTeam } from '../../src/app/core/multiplayer/team-validation';
import { MOVE_LIBRARY } from '../../src/app/core/models/move.model';
import { MAX_TEAM_SIZE, MOVES_PER_POKEMON, type TeamPokemon } from '../../src/app/core/models/team.model';
import { germanSpeciesName } from '../../src/app/core/models/species-names.de';
import { knownItemId } from '../../src/app/core/models/item.model';
import { knownNatureId } from '../../src/app/core/models/nature.model';

const SPECIES_DEX = Dex.forGen(6);
const LEARNSETS_URL = new URL('../../public/assets/data/learnsets-gen6.json', import.meta.url);

/** What an agent sends for one team member (names or ids, case-insensitive). */
export interface AgentMonInput {
  species: string | number;
  moves: string[];
  item?: string | null;
  nature?: string;
  ability?: string;
}

/** One move as an agent sees it (data from the Gen 6 dex). */
export interface MoveInfo {
  id: string;
  name: string;
  type: string;
  category: string;
  power: number;
  accuracy: number | true;
  pp: number;
  priority: number;
  target: string;
  description: string;
}

export type TeamCheck =
  | { ok: true; team: TeamPokemon[] }
  | { ok: false; problems: string[] };

/** Lowercase letters and digits only (the dex id style). */
function toId(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '');
}

/** Moves a random set should not carry although their power looks good. */
const AWKWARD_MOVES = new Set(['focuspunch', 'dreameater', 'uproar', 'lastresort', 'belch', 'synchronoise', 'futuresight', 'doomdesire', 'skyattack', 'solarbeam', 'fly', 'dig', 'dive', 'bounce', 'shadowforce', 'phantomforce', 'skydrop']);

export class TeamBuilder {
  private readonly table: Readonly<Record<string, readonly string[]>>;
  readonly dex: DexSource;
  /** Name / id (English and German, as ids) → species id, for every species the server knows. */
  private readonly speciesIndex = new Map<string, string>();

  constructor(table?: Readonly<Record<string, readonly string[]>>) {
    this.table = table ?? (JSON.parse(readFileSync(LEARNSETS_URL, 'utf8')) as Record<string, readonly string[]>);
    this.dex = tableDexSource(this.table);
    for (const id of Object.keys(this.table)) {
      const species = SPECIES_DEX.species.get(id);
      if (!species?.exists) continue;
      this.speciesIndex.set(id, id);
      this.speciesIndex.set(toId(species.name), id);
      this.speciesIndex.set(String(species.num), id);
      this.speciesIndex.set(toId(germanSpeciesName(species.num, id)), id);
    }
  }

  /** The species id for a name / id / dex number, or null. */
  resolveSpecies(query: string | number): string | null {
    return this.speciesIndex.get(typeof query === 'number' ? String(query) : toId(query)) ?? null;
  }

  /** Every learnable move of a species that the game can show, strongest first. */
  legalMoves(species: string | number): MoveInfo[] | null {
    const id = this.resolveSpecies(species);
    if (!id) return null;
    return (this.table[id] ?? [])
      .filter((moveId) => MOVE_LIBRARY.some((m) => m.showdownId === moveId))
      .map((moveId) => this.moveInfo(moveId))
      .filter((info): info is MoveInfo => info !== null)
      .sort((a, b) => b.power - a.power || a.name.localeCompare(b.name));
  }

  /** Dex data of one move, or null for an unknown id. */
  moveInfo(moveId: string): MoveInfo | null {
    const move = MOVE_DEX.moves.get(moveId);
    if (!move?.exists) return null;
    return {
      id: move.id,
      name: move.name,
      type: move.type,
      category: move.category,
      power: move.basePower,
      accuracy: move.accuracy,
      pp: move.pp,
      priority: move.priority,
      target: move.target,
      description: move.shortDesc || move.desc,
    };
  }

  /** Species facts an agent may want while building (types, base stats, abilities). */
  speciesInfo(query: string | number): Record<string, unknown> | null {
    const id = this.resolveSpecies(query);
    if (!id) return null;
    const species = SPECIES_DEX.species.get(id);
    return {
      id,
      num: species.num,
      name: species.name,
      germanName: germanSpeciesName(species.num, id),
      types: [...species.types],
      baseStats: { ...species.baseStats },
      abilities: Object.values(species.abilities).map((name) => toId(name as string)),
      fullyEvolved: !species.nfe,
    };
  }

  /** Turns agent input into the wire team and validates it like the server. */
  async build(input: readonly AgentMonInput[], maxSize = MAX_TEAM_SIZE): Promise<TeamCheck> {
    const problems: string[] = [];
    const raw: Record<string, unknown>[] = [];
    if (input.length < 1) problems.push('The team needs at least one Pokémon.');
    if (input.length > maxSize) problems.push(`At most ${maxSize} Pokémon per team.`);
    input.forEach((mon, index) => {
      const where = `#${index + 1} (${mon.species})`;
      const id = this.resolveSpecies(mon.species);
      if (!id) {
        problems.push(`${where}: unknown species.`);
        return;
      }
      const species = SPECIES_DEX.species.get(id);
      const moves: string[] = [];
      for (const name of mon.moves.slice(0, MOVES_PER_POKEMON)) {
        const move = MOVE_DEX.moves.get(name);
        if (!move?.exists) problems.push(`${where}: unknown move "${name}".`);
        else moves.push(move.id);
      }
      if (mon.moves.length > MOVES_PER_POKEMON) problems.push(`${where}: at most ${MOVES_PER_POKEMON} moves.`);
      const item = mon.item ? toId(mon.item) : null;
      if (item && !knownItemId(item)) problems.push(`${where}: unknown item "${mon.item}".`);
      const nature = mon.nature ? toId(mon.nature) : undefined;
      if (nature && !knownNatureId(nature)) problems.push(`${where}: unknown nature "${mon.nature}".`);
      raw.push({
        speciesNum: species.num,
        speciesId: id,
        name: germanSpeciesName(species.num, id),
        types: [...species.types],
        moves,
        item,
        ...(nature ? { nature } : {}),
        ...(mon.ability ? { ability: toId(mon.ability) } : {}),
      });
    });
    if (problems.length) return { ok: false, problems };
    const res = await validateTeam(raw, { strict: true, dex: this.dex, maxSize });
    if (!res.ok) return { ok: false, problems: res.problems.map((p) => (p.index >= 0 ? `#${p.index + 1}: ${p.reason}` : p.reason)) };
    return { ok: true, team: res.team };
  }

  /**
   * A random legal team: fully evolved species, each with its strongest
   * same-type attack plus the strongest attacks of other types (coverage).
   */
  async randomTeam(size = 3, random: (n: number) => number = randomInt): Promise<TeamCheck> {
    const pool = Object.keys(this.table).filter((id) => {
      const species = SPECIES_DEX.species.get(id);
      return species?.exists && !species.nfe && this.attacks(id).length >= 2;
    });
    const picked = new Set<string>();
    while (picked.size < Math.min(size, MAX_TEAM_SIZE) && picked.size < pool.length) {
      picked.add(pool[random(pool.length)]!);
    }
    const input: AgentMonInput[] = [...picked].map((id) => ({ species: id, moves: this.bestMoves(id) }));
    return this.build(input);
  }

  /** Damaging, game-known moves of a species with their effective score. */
  private attacks(id: string): { id: string; type: string; score: number }[] {
    const types = SPECIES_DEX.species.get(id).types;
    return (this.table[id] ?? [])
      .filter((moveId) => MOVE_LIBRARY.some((m) => m.showdownId === moveId))
      .map((moveId) => MOVE_DEX.moves.get(moveId))
      .filter((move) => move.exists && move.basePower > 0 && move.basePower < 200 && !this.awkward(move))
      .map((move) => {
        const accuracy = move.accuracy === true ? 1 : move.accuracy / 100;
        const stab = types.includes(move.type) ? 1.5 : 1;
        // Prefer the side of the split the species hits harder with.
        const stats = SPECIES_DEX.species.get(id).baseStats;
        const strong = move.category === 'Physical' ? stats.atk >= stats.spa : stats.spa >= stats.atk;
        return { id: move.id, type: move.type, score: move.basePower * accuracy * stab * (strong ? 1 : 0.7) };
      })
      .sort((a, b) => b.score - a.score);
  }

  /**
   * Strong-looking moves that waste turns or need a setup a random set lacks:
   * recharge / charge turns, self-KO, rampage locks, Focus Punch, Dream Eater,
   * Last Resort and the like.
   */
  private awkward(move: ReturnType<typeof MOVE_DEX.moves.get>): boolean {
    return (
      !!move.flags['recharge'] ||
      !!move.flags['charge'] ||
      !!move.selfdestruct ||
      move.self?.volatileStatus === 'lockedmove' ||
      AWKWARD_MOVES.has(move.id)
    );
  }

  private bestMoves(id: string): string[] {
    const chosen: string[] = [];
    const usedTypes = new Set<string>();
    for (const move of this.attacks(id)) {
      if (chosen.length >= MOVES_PER_POKEMON) break;
      if (usedTypes.has(move.type)) continue;
      chosen.push(move.id);
      usedTypes.add(move.type);
    }
    return chosen;
  }
}
