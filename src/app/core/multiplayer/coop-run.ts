import { BattleBackground, background, sceneForGymType, timeOfDay } from '../battle/battle-background';
import { CoopChallenge, CoopRunChoice, CoopRunLeg, NpcTrainer, TournamentMatchRef } from '../battle/engine/events';
import { ELITE_FOUR_REGIONS } from '../models/elite-four.model';
import { GYM_REGIONS } from '../models/gym-leader.model';
import { MASTERS_EIGHT_REGION } from '../models/masters-eight/masters-eight.model';
import type { GymLeader, RunMember, RunRegion } from '../models/trainer-run.model';
import type { RunCarry } from '../services/trainer-run.service';

/** The regions a coop run can go through, playable ones only. */
export function coopRunRegions(challenge: CoopChallenge): RunRegion[] {
  const regions =
    challenge === 'gyms' ? GYM_REGIONS : challenge === 'masters-eight' ? [MASTERS_EIGHT_REGION] : ELITE_FOUR_REGIONS;
  return regions.filter((r) => r.available && r.members.length);
}

/** What the host starts a battle with besides the seats: the NPC, the field, a run's leg or a tournament match. */
export interface StartExtras {
  npc?: NpcTrainer;
  background?: BattleBackground;
  run?: CoopRunLeg;
  tournament?: TournamentMatchRef;
  /** Lobby host's item choice: one bag every human seat gets, plus the use limit. */
  items?: LobbyItems;
}

/** The lobby's item rules before they are expanded to per-seat bags in the engine config. */
export interface LobbyItems {
  bag?: Record<string, number>;
  maxUsesPerBattle?: number;
}

/**
 * A coop run on the host (docs/multiplayer-concept.md, "Modes"): both players
 * fight a region's authored trainers in order as multi battles; HP is restored
 * every fight, status and PP of the shared party carry over, one loss ends the
 * run. Plain class: the session asks it for each fight's start.
 */
export class CoopRun {
  private readonly region: RunRegion;
  /** The trainers in fight order: the region's, plus a rolled champion if chosen. */
  private readonly members: RunMember[];
  private index = 0;
  private carry: RunCarry | null = null;
  status: 'active' | 'won' | 'lost' = 'active';

  constructor(readonly choice: CoopRunChoice) {
    const region = coopRunRegions(choice.challenge).find((r) => r.id === choice.regionId);
    if (!region) throw new Error(`Unbekannte Region: ${choice.regionId}.`);
    this.region = region;
    const pool = this.choice.challenge === 'elite-four' && this.choice.champion ? region.champions : undefined;
    const champion = pool?.length ? pool[Math.floor(Math.random() * pool.length)] : undefined;
    this.members = champion ? [...region.members, champion] : [...region.members];
  }

  /** The trainer of the current fight. */
  get member(): RunMember {
    return this.members[this.index];
  }

  /** The next fight's start, or null once the run is over (won or lost). */
  next(): StartExtras | null {
    if (this.status !== 'active') return null;
    const m = this.member;
    return {
      npc: {
        avatarId: m.trainerId,
        name: m.name,
        team: m.team.map((p) => ({
          speciesNum: p.speciesNum,
          name: p.name,
          types: p.types,
          moves: p.moves,
          item: p.item ?? null,
        })),
      },
      background: this.backgroundFor(m),
      run: { ...this.choice, index: this.index, total: this.members.length, carry: this.carry },
    };
  }

  /**
   * Gym leaders fight on their type's scene, the Elite Four in their hall, the
   * Masters 8 in the Wyndon Stadium (night for the final against Rot).
   */
  private backgroundFor(m: RunMember): BattleBackground {
    if (this.choice.challenge === 'masters-eight') {
      const members = this.members;
      return background('arena', m === members[members.length - 1] ? 'night' : 'day');
    }
    return background(
      this.choice.challenge === 'gyms' ? sceneForGymType((m as GymLeader).type) : 'elite-four',
      timeOfDay(new Date()),
    );
  }

  /**
   * The outcome of fight `index`: a win moves on with `carry`, a loss ends the
   * run. Only the current fight counts, so a repeated report changes nothing.
   */
  record(index: number, won: boolean, carry: RunCarry | null): void {
    if (this.status !== 'active' || index !== this.index) return;
    if (!won) {
      this.status = 'lost';
      return;
    }
    if (this.index + 1 >= this.members.length) {
      this.status = 'won';
      return;
    }
    this.index++;
    this.carry = carry;
  }
}
