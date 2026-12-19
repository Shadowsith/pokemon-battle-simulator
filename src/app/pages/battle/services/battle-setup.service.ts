import { Injectable, inject } from '@angular/core';
import { BattlePokemon, freshBoosts, freshStatus } from '../../../core/models/pokemon.model';
import { toBattlePokemon } from '../../../core/models/battle-pokemon';
import { BattleFormat } from '../../../core/battle/battle-format';
import {
  BattleBackground,
  SceneId,
  background,
  randomOutdoorScene,
  sceneForGymType,
  timeOfDay
} from '../../../core/battle/battle-background';
import { CustomBattleConfig, rulesToNpcOptions } from '../../../core/models/custom-battle.model';
import { BAG_ITEMS, BagPocket } from '../../../core/models/bag-item.model';
import { STANDARD_START_BAG } from '../../../core/models/run-recovery-rules.model';
import { Bag } from '../../../core/battle/bag';
import type { GymLeader, RunMember } from '../../../core/models/trainer-run.model';
import { AudioService, BattleMusicTheme } from '../../../core/services/audio.service';
import { isCoopMode, isTeamMode } from '../../../core/battle/engine/events';
import { setTeamParties } from '../../../core/multiplayer/team-seats';
import { coopRunRegions } from '../../../core/multiplayer/coop-run';
import { CustomBattleService } from '../../../core/services/custom-battle.service';
import { EliteFourRunService } from '../../../core/services/elite-four-run.service';
import { GameNameService } from '../../../core/services/game-name.service';
import { GymRunService } from '../../../core/services/gym-run.service';
import { MastersEightRunService } from '../../../core/services/masters-eight-run.service';
import type { MasterMember } from '../../../core/models/masters-eight/masters-eight.model';
import { NpcPokemon, NpcTeamService } from '../../../core/services/npc-team.service';
import { SettingsService } from '../../../core/services/settings.service';
import { TournamentFight, TournamentService } from '../../../core/services/tournament.service';
import { TrainerRosterService } from '../../../core/services/trainer-roster.service';
import { CupRunService } from '../../../core/services/cup-run.service';
import { RunCarry, RunProgressService } from '../../../core/services/run-progress.service';
import type { TeamPokemon } from '../../../core/models/team.model';
import type { NatureId } from '../../../core/models/nature.model';
import { AbilityId, speciesAbilitiesByDex } from '../../../core/models/ability.model';
import { fallbackOpponentMoves, makeGlurak, movesByIds } from '../battle-defaults';
import { Move } from '../../../core/models/move.model';
import { BattleLink } from '../../../core/multiplayer/battle-link';
import { SessionService } from '../../../core/multiplayer/session.service';
import { PROTOCOL_VERSION } from '../../../core/multiplayer/protocol';
import { ReplayHeader, ReplayMode, ReplayTrainer, ReplayViewer } from '../../../core/replay/replay.model';
import { BattleStageService } from './battle-stage.service';
import { BattleStateService } from './battle-state.service';

/** VS-intro length before the send-out starts on its own. */
const INTRO_MS = 2400;

/** How long the VS intro stays up (exported for the replay playback's intro). */
export const BATTLE_INTRO_MS = INTRO_MS;

/**
 * Where this battle comes from (random, Custom Battle, a run leg, debug) and
 * how both parties are built for it.
 */
@Injectable()
export class BattleSetupService {
  private readonly state = inject(BattleStateService);
  private readonly stage = inject(BattleStageService);
  private readonly settings = inject(SettingsService);
  private readonly roster = inject(TrainerRosterService);
  private readonly npcTeam = inject(NpcTeamService);
  private readonly audio = inject(AudioService);
  private readonly e4Svc = inject(EliteFourRunService);
  private readonly gymSvc = inject(GymRunService);
  private readonly mastersSvc = inject(MastersEightRunService);
  private readonly cupSvc = inject(CupRunService);
  private readonly gn = inject(GameNameService);

  /** Localized species / move names for the UI language active when the battle starts. */
  private readonly nameFor = (num: number, fallback?: string): string => this.gn.species(num, fallback);
  private readonly moveNameFor = (id: string, fallback?: string): string => this.gn.move(id, fallback);

  /** Set when this battle was launched from the Custom Battle config page. */
  readonly customBattle: CustomBattleConfig | null = inject(CustomBattleService).take();

  /** Set when this battle is one leg of a run (Top-Vier, Arenaleiter or a cup). */
  readonly challenge: { svc: RunProgressService; member: RunMember } | null = this.takeChallenge();
  private readonly sessionSvc = inject(SessionService);
  /** Set when this battle is a multiplayer battle started from the lobby. */
  readonly multiplayer: BattleLink | null = this.sessionSvc.takeBattle();
  /** A rematch's link: a second start after this page already took the first one. */
  get rematchLink(): BattleLink | null {
    return this.multiplayer ? this.sessionSvc.currentBattle() : null;
  }
  /** Set when this battle is the player's next tournament match. */
  readonly tournament: TournamentFight | null = inject(TournamentService).takePending();
  /** "Arenaleiter" / "Arenaleiterin" for a gym leader's VS intro, else null. */
  readonly gymTitle = (this.challenge?.member as GymLeader | undefined)?.badge
    ? this.challenge!.member.title.split(' ')[0]
    : null;
  /** Rank + title for a Masters 8 member's VS intro, else null. */
  readonly masterIntro = (() => {
    const m = this.challenge?.member as MasterMember | undefined;
    return m && typeof m.rank === 'number' ? { rank: m.rank, title: m.title } : null;
  })();

  /** The in-flight NPC-team roll; the send-out waits on it. */
  opponentRoll: Promise<void> | null = null;

  /** The battle theme this battle started with (the replay header records it). */
  private musicTrack: string | null = null;

  private takeChallenge(): { svc: RunProgressService; member: RunMember } | null {
    for (const svc of [this.e4Svc, this.gymSvc, this.mastersSvc, this.cupSvc] as RunProgressService[]) {
      const member = svc.takePending();
      if (member) return { svc, member };
    }
    return null;
  }

  /**
   * Fresh battle: pick the format, heal the player team, set up the NPC trainer
   * + party and start the music. Resolves with how long the VS intro should
   * stay up before the send-out.
   */
  async prepare(): Promise<number> {
    const s = this.state;
    s.reseed();
    s.format.set(this.pickFormat());
    s.background.set(this.pickBackground());
    this.resetTeams();
    this.applyBags();
    s.outcome.set(null);
    s.log.set(null);
    s.phase.set('intro');
    const mp = this.multiplayer ?? this.rematchLink;
    this.musicTrack = this.audio.startBattleMusic(this.runMusic(mp));

    if (mp) {
      this.setMultiplayerParties(mp);
      this.opponentRoll = null;
      return INTRO_MS;
    }

    if (s.debug) {
      s.playerTeam.set([s.derivePlayerTeam()[0]]);
      s.activePlayer.set([0]);
      s.opponentTeam.set([makeGlurak((d) => s.hp(d), this.nameFor)]);
      s.activeOpponent.set([0]);
      s.opponentMovesets.set([fallbackOpponentMoves(this.moveNameFor)]);
      this.opponentRoll = null;
      return 0; // no VS intro, straight to send-out
    }

    if (this.customBattle) {
      const cfg = this.customBattle;
      if (cfg.mode === 'team') {
        this.setOpponentMons(cfg.team);
        this.opponentRoll = Promise.resolve();
      } else {
        this.opponentRoll = this.rollOpponentTeam(cfg);
      }
      const [avatarId] = await Promise.all([
        cfg.avatarId ? Promise.resolve(cfg.avatarId) : this.roster.randomId(),
        this.opponentRoll
      ]);
      s.npcAvatarId.set(avatarId);
      return INTRO_MS;
    }

    if (this.tournament) {
      const { opponent } = this.tournament;
      this.setOpponentMons(opponent.team);
      this.opponentRoll = Promise.resolve();
      s.npcAvatarId.set(opponent.trainerId);
      s.npcNameOverride.set(opponent.name);
      return INTRO_MS;
    }

    if (this.challenge) {
      const member = this.challenge.member;
      this.setOpponentMons(member.team);
      this.opponentRoll = Promise.resolve();
      s.npcAvatarId.set(member.trainerId);
      s.npcNameOverride.set(member.name);
      return INTRO_MS;
    }

    this.opponentRoll = this.rollOpponentTeam();
    const [avatarId] = await Promise.all([this.roster.randomId(), this.opponentRoll]);
    s.npcAvatarId.set(avatarId);
    return INTRO_MS;
  }

  /** Gym leader / Elite Four / Masters 8 fights (alone or a coop run) get their generation's theme; others a random one. */
  private runMusic(mp: BattleLink | null): { theme: BattleMusicTheme; gen: number } | undefined {
    const run = mp?.config.run;
    if (run) {
      const region = coopRunRegions(run.challenge).find((r) => r.id === run.regionId);
      if (run.challenge === 'masters-eight') {
        // The Master's home generation picks the theme, not the region's.
        const gen = (region?.members[run.index] as MasterMember | undefined)?.gen ?? region?.gen;
        return gen ? { theme: 'elite4', gen } : undefined;
      }
      return region?.gen ? { theme: run.challenge === 'gyms' ? 'arena' : 'elite4', gen: region.gen } : undefined;
    }
    return this.challenge?.svc.music();
  }

  /** Singles or doubles for this battle. Doubles needs 2+ Pokémon in the player's team. */
  private pickFormat(): BattleFormat {
    const size = this.ownTeam()?.length ?? this.state.playerTeam().length;
    if (this.state.debug || size < 2) return 'singles';
    if (this.customBattle) return this.customBattle.format;
    if (this.tournament) return this.tournament.config.format;
    if (this.challenge) return this.challenge.svc.run()?.format ?? 'singles';
    return this.settings.allowDoubleBattles() && Math.random() < 0.5 ? 'doubles' : 'singles';
  }

  /**
   * Scene for this battle (day/night from the device clock). The debug battle
   * keeps whatever the debug panel last chose; a run service with a fixed
   * venue (Masters 8) overrides scene and time entirely.
   */
  private pickBackground(): BattleBackground {
    if (this.state.debug) return this.state.background();
    return (
      this.challenge?.svc.backgroundFor(this.challenge.member) ??
      background(this.pickScene(), timeOfDay(new Date()))
    );
  }

  private pickScene(): SceneId {
    const custom = this.customBattle?.background ?? this.tournament?.config.background;
    if (custom) return custom === 'random' ? randomOutdoorScene() : custom;
    const runScene = this.challenge?.svc.sceneFor(this.challenge.member);
    if (runScene) return runScene === 'random' ? randomOutdoorScene() : runScene;
    if (this.challenge) {
      // Gym leaders fight on their type's scene, the Elite Four in their hall.
      return this.challenge.svc === this.gymSvc
        ? sceneForGymType((this.challenge.member as GymLeader).type)
        : 'elite-four';
    }
    return randomOutdoorScene();
  }

  /**
   * Puts an exact, pre-built party on the opponent's side (Top 4, custom
   * "team" mode, tournament). `moves` are @pkmn/sim ids resolved against MOVE_LIBRARY.
   */
  private setOpponentMons(
    mons: {
      speciesNum: number;
      name: string;
      types: string[];
      moves: string[];
      item?: string | null;
      nature?: NatureId;
      ability?: AbilityId;
    }[]
  ): void {
    const s = this.state;
    s.opponentTeam.set(
      mons.map((m) =>
        toBattlePokemon({ ...m, ability: m.ability ?? this.rollNpcAbility(m.speciesNum) }, (d) => s.hp(d), this.nameFor)
      )
    );
    s.opponentMovesets.set(mons.map((m) => this.npcMoveset(movesByIds(m.moves, this.moveNameFor))));
    s.activeOpponent.set(s.initialActive(mons.length));
  }

  /**
   * Multiplayer: both parties, the format and the seed come from the host's
   * start config. PvP: this device's party stands at the bottom, the other
   * trainer's at the top, and both sides count PP (two humans).
   */
  private setMultiplayerParties(link: BattleLink): void {
    const s = this.state;
    const { config } = link;
    s.reseed(config.seed);
    s.format.set(config.format);
    if (config.background) s.background.set(config.background);
    const party = (seat: number) => config.teams[seat] ?? [];
    const mons = (seat: number) => party(seat).map((m) => toBattlePokemon(m, (d) => s.hp(d), this.nameFor));
    const sets = (seat: number) => party(seat).map((m) => movesByIds(m.moves, this.moveNameFor));
    if (isCoopMode(config.mode)) {
      this.setCoopParties(link, mons, sets);
      return;
    }
    if (isTeamMode(config.mode)) {
      // 2 vs 2: this device's team at the bottom, each player on their own position.
      setTeamParties(s, config, link.me.side, mons, sets);
      return;
    }
    s.playerTeam.set(mons(link.me.seat));
    s.playerMovesets.set(sets(link.me.seat));
    s.opponentTeam.set(mons(link.other.seat));
    s.opponentMovesets.set(sets(link.other.seat));
    s.activePlayer.set(s.initialActive(s.playerTeam().length));
    s.activeOpponent.set(s.initialActive(s.opponentTeam().length));
    s.ppSides = { player: true, opponent: true };
    s.npcAvatarId.set(link.other.avatarId);
    s.npcNameOverride.set(link.other.name);
  }

  /**
   * Coop: both players share the bottom side, seat 0 on position 0 and seat 1
   * on position 1, each with their own party (`owners`); the host's NPC stands
   * at the top. Both devices build the same parties, so the engine's party
   * indices mean the same everywhere. Only the players count PP.
   */
  private setCoopParties(
    link: BattleLink,
    mons: (seat: number) => BattlePokemon[],
    sets: (seat: number) => Move[][],
  ): void {
    const s = this.state;
    const seats = [...link.config.seats].filter((x) => x.side === 'player').sort((a, b) => a.seat - b.seat);
    s.playerTeam.set(seats.flatMap((x) => mons(x.seat)));
    s.playerMovesets.set(seats.flatMap((x) => sets(x.seat)));
    s.owners = { player: seats.flatMap((x) => mons(x.seat).map(() => x.pos ?? 0)), opponent: null };
    s.activePlayer.set(s.initialActive(s.playerTeam().length, s.owners.player));
    const npc = link.config.npc;
    this.setOpponentMons(npc?.team ?? []);
    if (!s.opponentTeam().length) {
      s.opponentTeam.set([makeGlurak((d) => s.hp(d), this.nameFor)]);
      s.opponentMovesets.set([fallbackOpponentMoves(this.moveNameFor)]);
      s.activeOpponent.set(s.initialActive(1));
    }
    s.ppSides = { player: true, opponent: false };
    s.npcAvatarId.set(npc?.avatarId ?? link.other.avatarId);
    s.npcNameOverride.set(npc?.name ?? null);
    // A coop run: status and PP of the shared party from the previous won fight.
    const carry = link.config.run?.carry;
    if (carry) this.applyCarry(carry);
  }

  /** Roll a fresh NPC party. Size and type constraints come from a Custom Battle
   *  config when given, otherwise the party mirrors the player's team size
   *  (at least two in doubles). Falls back to a lone Glurak if generation yields nothing. */
  private async rollOpponentTeam(cfg?: CustomBattleConfig): Promise<void> {
    const s = this.state;
    const minSize = s.isDoubles() ? 2 : 1;
    const size = Math.max(minSize, cfg?.opponentCount ?? s.playerTeam().length);
    // A plain random battle rolls random NPC natures; a Custom Battle only when
    // its "Zufälliges Wesen" option is on (tournaments and runs stay neutral).
    const opts = cfg
      ? { ...rulesToNpcOptions(cfg), randomNatures: cfg.randomNatures }
      : { randomNatures: true };
    let rolled: NpcPokemon[] = [];
    try {
      rolled = await this.npcTeam.generate(size, opts);
    } catch {
      rolled = [];
    }

    if (!rolled.length) {
      s.opponentTeam.set([{ ...makeGlurak((d) => s.hp(d), this.nameFor), ability: this.rollNpcAbility(6) }]);
      s.opponentMovesets.set([fallbackOpponentMoves(this.moveNameFor)]);
    } else {
      s.opponentTeam.set(
        rolled.map((r) =>
          toBattlePokemon(
            {
              speciesNum: r.dexId,
              name: r.name,
              types: r.types,
              item: r.item,
              nature: r.nature,
              ability: r.ability ?? this.rollNpcAbility(r.dexId)
            },
            (d) => s.hp(d),
            this.nameFor
          )
        )
      );
      s.opponentMovesets.set(
        rolled.map((r) =>
          this.npcMoveset(r.moves.map((m) => ({ ...m, name: this.moveNameFor(m.showdownId, m.name) }))),
        )
      );
    }
    s.activeOpponent.set(s.initialActive(s.opponentTeam().length));
  }

  /** An NPC moveset, or the fallback set when none of its moves are known. */
  private npcMoveset(moves: Move[]): Move[] {
    return moves.length ? moves : fallbackOpponentMoves(this.moveNameFor);
  }

  /**
   * An NPC Pokémon's ability for this battle: one of the species' available
   * ability slots (0, 1, H), rolled with the battle rng at the start of each
   * fight. The battle rng is seeded per battle, so every device of a
   * multiplayer battle rolls the same abilities. Unknown species → undefined
   * (toBattlePokemon falls back to the slot-1 default).
   */
  private rollNpcAbility(speciesNum: number): AbilityId | undefined {
    const abilities = speciesAbilitiesByDex(speciesNum);
    if (!abilities.length) return undefined;
    return abilities[Math.floor(this.state.rng() * abilities.length)];
  }

  private resetTeams(): void {
    const s = this.state;
    // Heal whatever NPC party is still on the field; rollOpponentTeam() replaces it.
    s.opponentTeam.update((team) =>
      team.map((p) => ({ ...p, currentHp: p.maxHp, status: freshStatus(), boosts: freshBoosts() }))
    );
    s.activeOpponent.set(s.initialActive(s.opponentTeam().length));
    const own = this.ownTeam();
    s.playerTeam.set(s.derivePlayerTeam(own));
    s.playerMovesets.set(s.derivePlayerMovesets(own));
    s.owners = { player: null, opponent: null };
    s.ppSides = { player: true, opponent: false };
    s.activePlayer.set(s.initialActive(s.playerTeam().length));
    s.movePp.set({});
    s.bags = { player: [], opponent: [] };
    s.maxItemUses = 0;
    this.applyRunCarry();
    s.resetVolatiles();
    s.resetMenu();
    this.stage.resetSprites();
  }

  /**
   * Phase A/B items: the starting bags and the per-battle use limit for this
   * battle — from the Custom Battle config, the multiplayer start config, a
   * fixed test bag in the debug battle, or (run leg, phase B) the run
   * inventory's bag for the player and the member's authored bag for the NPC.
   */
  private applyBags(): void {
    const s = this.state;
    const mp = this.multiplayer ?? this.rematchLink;
    if (mp?.config.items) {
      s.maxItemUses = mp.config.items.maxUsesPerBattle ?? 0;
      for (const seat of mp.config.seats) {
        if (seat.npc) continue;
        const counts = mp.config.items.bags?.[seat.seat];
        if (!counts) continue;
        const pos = seat.pos ?? 0;
        s.setBag(seat.side, pos, Bag.from(counts));
      }
      return;
    }
    if (this.customBattle) {
      const items = this.customBattle.items;
      s.maxItemUses = items.maxUsesPerBattle;
      if (items.player.enabled) s.setBag('player', 0, Bag.from(items.player.bag));
      const opp = items.opponent;
      if (opp.mode === 'custom') s.setBag('opponent', 0, Bag.from(opp.bag));
      else if (opp.mode === 'random' && opp.count > 0) s.setBag('opponent', 0, this.rollRandomBag(opp.count, opp.pockets));
      return;
    }
    if (this.challenge) {
      // Run leg (phase B): the player's starting bag comes from the run's
      // recovery rules — the inventory ('keep') or the standard set
      // ('refill'); no bag when the rules disallow items. The NPC fights
      // with its authored bag when the member has one.
      const svc = this.challenge.svc;
      const rules = svc.recoveryRules();
      if (rules.itemsAllowed) {
        const counts = rules.bag === 'refill' ? STANDARD_START_BAG : svc.run()?.inventory.bag;
        const bag = Bag.from(counts);
        if (!bag.isEmpty) s.setBag('player', 0, bag);
      }
      const npcBag = this.challenge.member.bag;
      if (npcBag && svc.npcItemsAllowed()) s.setBag('opponent', 0, Bag.from(npcBag));
      return;
    }
    if (s.debug) {
      // Debug battle: a fixed test bag so items can be tried out by hand.
      s.setBag('player', 0, Bag.from({ hyperpotion: 3, fullrestore: 1, fullheal: 2, revive: 2, ether: 2, xattack: 2, xspeed: 1 }));
    }
  }

  /** `count` random items from the chosen pockets, rolled with the battle rng (deterministic per seed). */
  private rollRandomBag(count: number, pockets: BagPocket[]): Bag {
    const pool = BAG_ITEMS.filter((it) => pockets.includes(it.pocket));
    const bag = new Bag();
    for (let i = 0; i < count && pool.length; i++) {
      bag.add(pool[Math.floor(this.state.rng() * pool.length)].id, 1);
    }
    return bag;
  }

  /**
   * The party the player fights with when it isn't the active team: a
   * multiplayer tournament's NPC match uses the team locked in the lobby, a cup
   * the Pokémon chosen at its start.
   */
  private ownTeam(): TeamPokemon[] | undefined {
    return this.tournament?.team ?? this.challenge?.svc.entryTeam() ?? undefined;
  }

  /**
   * Run leg: in a fresh (full-HP) team, restore the spent PP and lingering
   * major status carried over from the previous won fight.
   */
  private applyRunCarry(): void {
    const carry = this.challenge?.svc.run()?.carry;
    if (carry) this.applyCarry(carry);
  }

  private applyCarry(carry: RunCarry): void {
    this.state.playerTeam.update((team) =>
      team.map((p, i) => {
        // Phase B (B0): a carry with per-slot HP keeps damage (0 = fainted,
        // null = revived to full); without it the fresh full-HP team stands.
        const hp = carry.hp?.[i];
        const currentHp =
          hp === undefined || hp === null
            ? p.currentHp
            : Math.max(0, Math.min(p.maxHp, Math.floor(hp)));
        return {
          ...p,
          currentHp,
          status: { ...freshStatus(), ...(carry.status[i] ?? {}) },
        };
      })
    );
    this.state.movePp.set({ ...carry.pp });
  }

  /** Snapshot the player team's HP, status + PP for the next leg of a run. */
  snapshotRunCarry(): RunCarry {
    return {
      status: this.state.playerTeam().map((p) =>
        p.currentHp <= 0
          ? { major: null, toxicTurns: 0, sleepTurns: 0 }
          : { major: p.status.major, toxicTurns: p.status.toxicTurns, sleepTurns: p.status.sleepTurns }
      ),
      pp: { ...this.state.movePp() },
      hp: this.state.playerTeam().map((p) => Math.max(0, p.currentHp)),
    };
  }

  /** The player's remaining bag after the fight, for the run inventory (phase B, 8.5). */
  snapshotRunBag(): Record<string, number> | undefined {
    return this.state.bags.player[0]?.toJSON();
  }

  /**
   * The replay header of this battle: where it came from, who fought it and
   * how the recording device saw it (`viewer`), so a playback can rebuild the
   * screen exactly. Called once the battle is prepared (`prepare`), when the
   * recording starts.
   */
  replayHeader(viewer: ReplayViewer): ReplayHeader {
    const s = this.state;
    const mp = this.multiplayer ?? this.rematchLink;
    const mode: ReplayMode = mp
      ? mp.config.mode
      : this.tournament
        ? 'tournament'
        : this.challenge
          ? ((this.challenge.svc.statsKey() as ReplayMode | null) ?? 'custom')
          : this.customBattle
            ? 'custom'
            : 'random';
    const trainers: Record<'player' | 'opponent', ReplayTrainer> = mp
      ? {
          player: { name: mp.me.name, avatarId: mp.me.avatarId },
          opponent: isCoopMode(mp.config.mode)
            ? { name: mp.config.npc?.name ?? mp.other.name, avatarId: mp.config.npc?.avatarId ?? mp.other.avatarId }
            : { name: mp.other.name, avatarId: mp.other.avatarId },
        }
      : {
          player: { name: s.playerTeam()[0]?.name ?? '', avatarId: this.settings.trainerAvatar() },
          opponent: { name: s.npcName(), avatarId: s.npcAvatarId() },
        };
    return {
      mode,
      format: s.format(),
      viewer,
      trainers,
      background: s.background(),
      music: this.musicTrack ?? undefined,
      seed: s.seed,
      protocol: PROTOCOL_VERSION,
    };
  }
}

