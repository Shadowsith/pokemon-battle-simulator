import { Injectable, inject } from '@angular/core';
import { MOVE_LIBRARY, Move } from '../models/move.model';
import { DEFAULT_NATURE, NatureId, randomNature } from '../models/nature.model';
import { MoveInfo, SpeciesInfo } from '../models/team.model';
import { DamageCalcService } from './damage-calc.service';
import { DexDataService } from './dex-data.service';
import { GameNameService } from './game-name.service';
import { SettingsService } from './settings.service';
import { pickNpcItem } from '../battle/npc-items';
import { pickAbility, teamWeather } from '../battle/npc-abilities';
import type { AbilityId } from '../models/ability.model';
import { isIgnoredWeakMove, rollRandomMoveset } from '../battle/random-moveset';

/** One rolled NPC Pokémon: species identity plus a ready-to-use moveset. */
export interface NpcPokemon {
  dexId: number;
  name: string;
  /** Gen 5 type names, capitalised (e.g. "Fire"). */
  types: string[];
  moves: Move[];
  /** Held item id (item.model.ts), or null. */
  item: string | null;
  /** Nature id; the neutral default unless rolled with {@link NpcTeamOptions.randomNatures}. */
  nature: NatureId;
  /** Ability id, only set when rolled with {@link NpcTeamOptions.rollAbilities}. */
  ability?: AbilityId;
}

/** Primary-type constraints for a constrained roll (Custom Battle mode). */
export interface NpcTeamOptions {
  /** Force every Pokémon's primary type to equal this (case-insensitive). */
  singleType?: string | null;
  /** No primary type may repeat across the team. */
  distinctPrimaryTypes?: boolean;
  /** Primary types that must each appear exactly once (implies distinct). */
  guaranteedTypes?: string[];

  // --- cup rules (all optional; the defaults are the plain random roll) ---

  /** Extra species pool filter (cup rulesets). */
  speciesFilter?: (s: SpeciesInfo) => boolean;
  /** Only final stages (default true). Cups for unevolved Pokémon turn it off. */
  fullyEvolvedOnly?: boolean;
  /** Overrides the "Legendäre erlauben" setting; undefined = follow the setting. */
  legendaries?: boolean;
  /** At most this many legendaries per team; undefined = no cap. */
  maxLegendaries?: number;
  /** Which learnset the moves come from: everything (default) or level-up / evolution only. */
  learnset?: 'all' | 'natural';
  /** A damaging move only counts if it hits at least this hard (default 70). */
  minDamagingBp?: number;
  /** A species is skipped unless it can field this many strong attacks (default 3). */
  minDamaging?: number;
  /** Give Evolith (Eviolite) to a Pokémon that can still evolve, once per team. */
  preferEviolite?: boolean;
  /** Roll a random nature per Pokémon (default false = the neutral default). */
  randomNatures?: boolean;
  /**
   * 'strong' (default): the curated NPC set (strong attacks, few useful status
   * moves). 'random' (Random Cup): any legal moves, at most two status moves,
   * weak attacks without an extra effect left out; the thresholds above and
   * the NPC avoid list don't apply.
   */
  moveRoll?: 'strong' | 'random';
  /** Moves per Pokémon (default 5). */
  movesPerMon?: number;
  /**
   * Pick a fitting ability per Pokémon (npc-abilities.ts), aware of the team's
   * weather setters. Default false: no ability, the battle rolls one at the start.
   */
  rollAbilities?: boolean;
}

const MOVES_PER_NPC = 5;
/** A damaging move only counts for the NPC if it hits at least this hard. */
const MIN_DAMAGING_BP = 70;
/** A species is skipped unless it can field this many strong attacks. */
const MIN_DAMAGING = 3;
const MAX_STATUS = 2;

/**
 * Strong moves the battle engine doesn't fully model (recharge turns, charge
 * turns, self-KO, Focus Punch's flinch window, Last Resort's condition). Kept
 * out of NPC sets so the AI never wastes a turn or blows itself up.
 */
const NPC_AVOID = new Set([
  'hyperbeam', 'gigaimpact', 'blastburn', 'hydrocannon', 'frenzyplant', 'rockwrecker', 'roaroftime',
  'razorwind', 'skullbash', 'skyattack', 'freezeshock', 'iceburn',
  'fly', 'dig', 'dive', 'bounce', 'solarbeam', 'shadowforce',
  'selfdestruct', 'explosion', 'focuspunch', 'lastresort'
]);

/**
 * Status moves worth handing an NPC, best-first (setup, then recovery, then
 * status infliction). Restricted to effects the battle engine actually models -
 * stat stages, direct healing, and major-status / confusion infliction - so the
 * NPC never spends a turn on a move that does nothing. An entry is only used if
 * the species can learn it and it exists in MOVE_LIBRARY.
 */
const STATUS_PICKS = [
  // setup (stat stages)
  'shellsmash', 'quiverdance', 'dragondance', 'swordsdance', 'nastyplot', 'calmmind',
  'bulkup', 'coil', 'workup', 'growth', 'agility', 'rockpolish', 'honeclaws',
  'irondefense', 'amnesia', 'cosmicpower', 'meditate', 'sharpen',
  // recovery (handled by DamageCalcService.calculateRecovery)
  'roost', 'recover', 'softboiled', 'milkdrink', 'slackoff', 'healorder',
  'moonlight', 'morningsun', 'synthesis', 'rest',
  // major status / confusion infliction (handled by StatusService.rollInfliction)
  'spore', 'sleeppowder', 'lovelykiss', 'hypnosis', 'sing',
  'willowisp', 'thunderwave', 'toxic', 'glare', 'stunspore', 'poisonpowder', 'confuseray'
];

/**
 * Rolls a random NPC team: `size` distinct fully-evolved species, each with a
 * five-move set that leans on strong attacks (>= 70 BP), keeps at most two
 * status moves, and never ends up status-only.
 */
@Injectable({ providedIn: 'root' })
export class NpcTeamService {
  private readonly dex = inject(DexDataService);
  private readonly damageCalc = inject(DamageCalcService);
  private readonly settings = inject(SettingsService);
  private readonly gn = inject(GameNameService);
  private readonly moveById = new Map(MOVE_LIBRARY.map((m) => [m.showdownId, m] as const));

  async generate(size: number, opts: NpcTeamOptions = {}): Promise<NpcPokemon[]> {
    const [species, moveInfo] = await Promise.all([this.dex.species(), this.dex.moves()]);

    const allowLegendaries = opts.legendaries ?? this.settings.allowLegendaries();
    const evolvedOnly = opts.fullyEvolvedOnly ?? true;
    const single = opts.singleType ? opts.singleType.toLowerCase() : null;

    let pool = shuffle(
      species.filter(
        (s) =>
          (!evolvedOnly || s.fullyEvolved) &&
          (allowLegendaries || !s.legendary) &&
          (!opts.speciesFilter || opts.speciesFilter(s))
      )
    );
    if (single) pool = pool.filter((s) => primaryType(s) === single);
    if (!pool.length) return [];

    const distinct = !single && (!!opts.distinctPrimaryTypes || !!opts.guaranteedTypes?.length);
    const usedTypes = new Set<string>();
    const team: NpcPokemon[] = [];

    const thresholds = {
      bp: opts.minDamagingBp ?? MIN_DAMAGING_BP,
      count: opts.minDamaging ?? MIN_DAMAGING
    };
    let legendaryCount = 0;
    const speciesIds = new Map<number, string>();

    const tryAdd = async (s: SpeciesInfo): Promise<boolean> => {
      if (team.some((m) => m.dexId === s.num)) return false;
      if (s.legendary && opts.maxLegendaries !== undefined && legendaryCount >= opts.maxLegendaries) {
        return false;
      }
      const legal =
        opts.learnset === 'natural' ? await this.dex.naturalMoves(s.id) : await this.dex.legalMoves(s.id);
      const moves =
        opts.moveRoll === 'random'
          ? this.buildRandomMoveset(legal, moveInfo, opts.movesPerMon ?? MOVES_PER_NPC)
          : this.buildMoveset(s, legal, moveInfo, thresholds, opts.movesPerMon ?? MOVES_PER_NPC);
      if (!moves) return false;
      const taken = new Set(team.map((m) => m.item).filter((i): i is string => !!i));
      const item =
        opts.preferEviolite && !s.fullyEvolved && !taken.has('eviolite')
          ? 'eviolite'
          : pickNpcItem(
              { types: s.types, stats: this.damageCalc.statLine(s.num), moves, fullyEvolved: s.fullyEvolved, speciesId: s.id },
              taken
            );
      if (s.legendary) legendaryCount++;
      const nature = opts.randomNatures ? randomNature() : DEFAULT_NATURE;
      team.push({ dexId: s.num, name: this.gn.species(s.num, s.name), types: s.types, moves, item, nature });
      if (opts.rollAbilities) speciesIds.set(s.num, s.id);
      usedTypes.add(primaryType(s));
      return true;
    };

    // Pass 1: guarantee each requested primary type, one species apiece.
    for (const t of opts.guaranteedTypes ?? []) {
      if (team.length >= size) break;
      const want = t.toLowerCase();
      if (usedTypes.has(want)) continue;
      for (const s of pool) {
        if (primaryType(s) !== want) continue;
        if (await tryAdd(s)) break;
      }
    }

    // Pass 2: fill the remaining slots.
    for (const s of pool) {
      if (team.length >= size) break;
      if (distinct && usedTypes.has(primaryType(s))) continue;
      await tryAdd(s);
    }

    if (opts.rollAbilities) this.rollAbilities(team, speciesIds);
    return team;
  }

  /**
   * Two passes: first every Pokémon picks on its own, then (with the weather
   * setters the team now has) the ones without a setter ability pick again,
   * so Swift Swim & co. can see the team's rain.
   */
  private rollAbilities(team: NpcPokemon[], speciesIds: ReadonlyMap<number, string>): void {
    const pick = (m: NpcPokemon, teamWeatherSetters?: ReturnType<typeof teamWeather>) =>
      pickAbility({
        speciesId: speciesIds.get(m.dexId) ?? '',
        moves: m.moves,
        stats: this.damageCalc.statLine(m.dexId),
        teamWeatherSetters,
      });
    for (const m of team) m.ability = pick(m);
    const setters = teamWeather(team.map((m) => ({ moves: m.moves, ability: m.ability })));
    if (!setters.size) return;
    for (const m of team) {
      const ownSetter = teamWeather([{ moves: [], ability: m.ability }]).size > 0;
      if (!ownSetter) m.ability = pick(m, setters);
    }
  }

  /** A five-move set, or null when the species can't back three real attacks. */
  private buildMoveset(
    species: SpeciesInfo,
    legal: string[],
    info: Record<string, MoveInfo>,
    thresholds: { bp: number; count: number } = { bp: MIN_DAMAGING_BP, count: MIN_DAMAGING },
    perMon: number = MOVES_PER_NPC
  ): Move[] | null {
    const ownTypes = species.types.map((t) => t.toLowerCase());
    const known = legal.filter((id) => this.moveById.has(id) && info[id]);

    // Nudge the set toward the species' better offensive stat: a special
    // attacker's physical moves score lower, and vice-versa.
    const stats = this.damageCalc.statLine(species.num);
    const physFit = stats ? stats.atk / Math.max(stats.atk, stats.spa) : 1;
    const specFit = stats ? stats.spa / Math.max(stats.atk, stats.spa) : 1;

    const damaging = known
      .filter(
        (id) =>
          info[id].category !== 'status' && info[id].bp >= thresholds.bp && !NPC_AVOID.has(id)
      )
      .map((id) => {
        const stab = ownTypes.includes(info[id].type.toLowerCase()) ? 1.5 : 1;
        const fit = info[id].category === 'phys' ? physFit : specFit;
        const acc = this.damageCalc.accuracy(this.moveById.get(id) as Move);
        return { id, type: info[id].type, score: info[id].bp * stab * fit * acc };
      })
      .sort((a, b) => b.score - a.score);

    if (damaging.length < thresholds.count) return null;

    const status = STATUS_PICKS.filter(
      (id) => known.includes(id) && info[id].category === 'status'
    );

    // Aim for a mostly-attacking set: usually 0-1 status moves, sometimes 2,
    // never more - and enough to fill five slots if the species is short on
    // strong attacks.
    const want = [0, 1, 1, 2][Math.floor(Math.random() * 4)];
    const minStatus = perMon - Math.min(damaging.length, perMon);
    const statusCount = Math.min(MAX_STATUS, status.length, Math.max(minStatus, want));
    const attackCount = perMon - statusCount;

    const picks = [...this.spreadByType(damaging, attackCount), ...status.slice(0, statusCount)];
    return picks.map((id) => this.moveById.get(id) as Move);
  }

  /** Random Cup: any legal moves (weak plain attacks dropped), or null when none are left. */
  private buildRandomMoveset(legal: string[], info: Record<string, MoveInfo>, count: number): Move[] | null {
    const candidates = legal
      .filter((id) => this.moveById.has(id) && info[id] && !isIgnoredWeakMove(id))
      .map((id) => ({ id, status: info[id].category === 'status' }));
    const ids = rollRandomMoveset(candidates, count);
    return ids.length ? ids.map((id) => this.moveById.get(id) as Move) : null;
  }

  /**
   * Picks `n` attacks strongest-first, but skips a move whose type is already
   * covered until every remaining slot has to be filled - so the set gets
   * coverage instead of four near-identical moves.
   */
  private spreadByType(ranked: { id: string; type: string }[], n: number): string[] {
    const out: string[] = [];
    const seen = new Set<string>();
    for (const m of ranked) {
      if (out.length >= n) break;
      if (seen.has(m.type)) continue;
      out.push(m.id);
      seen.add(m.type);
    }
    for (const m of ranked) {
      if (out.length >= n) break;
      if (!out.includes(m.id)) out.push(m.id);
    }
    return out;
  }
}

/** A species' lowercased primary (first) type, or '' when it has none. */
function primaryType(s: SpeciesInfo): string {
  return (s.types[0] ?? '').toLowerCase();
}

function shuffle<T>(arr: T[]): T[] {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
