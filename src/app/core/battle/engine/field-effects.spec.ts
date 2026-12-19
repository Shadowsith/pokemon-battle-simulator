import { MOVE_LIBRARY, Move } from '../../models/move.model';
import { BattlePokemon, freshStatus } from '../../models/pokemon.model';
import { freshSideConditions } from '../side-conditions';
import { TAILWIND_TURNS, TERRAIN_TURNS, grassyTerrainHeal } from '../field-effects';
import { DamageCalcService, damageRoll } from '../../services/damage-calc.service';
import { StatusService } from '../../services/status.service';
import { BattleState } from './battle-state';
import { applyView, viewOf } from './battle-view';
import { Perspective } from './perspective';
import { Scenario, ScenarioBuilder, switchTo, useMove } from './testing';

/**
 * Engine scenarios for the field effects (Gen 8, L2 in
 * `docs/battle-logic-check.md` §4 "Missing tactics" rows "Trick Room teams",
 * "Tailwind offense" and "Terrain teams", plus §5.6's residual order):
 * Trick Room reversing the Speed order, Tailwind doubling one side's Speed,
 * the terrains' damage modifiers, status blocks and end-of-turn heal, and the
 * end-of-turn effects firing in @pkmn/sim's residual order.
 *
 * Expected values come from the sim's condition data (chainModify fractions,
 * residual priorities) and the pure helpers, never from engine output. Every
 * scenario ends with a scripted knock-out, because a scripted battle only
 * stops when it is decided; the scripted rng values are documented per turn:
 * one tie roll per action, then per damaging hit accuracy / crit / damage
 * roll (plus one roll per secondary the flow actually applies).
 */

const calc = new DamageCalcService();
const move = (id: string): Move => MOVE_LIBRARY.find((m) => m.showdownId === id)!;

/** One turn-order tie roll per action (singles: 2, doubles: 4). */
const ties = (n = 2): number[] => Array.from({ length: n }, () => 0.5);
/** One damaging hit: accuracy, no-crit (crit is 1/24) and the 0.93 damage roll. */
const hit = (): number[] => [0.5, 0.99, 0.5];
/**
 * One status-move hit aimed at a target: the accuracy roll plus the damage
 * roll, whose value the flow evaluates as an argument even for a move that
 * deals no damage (a pre-existing engine trait the scenario has to script).
 */
const statusHit = (): number[] => [0.5, 0.5];

const playerMon = (scenario: Scenario, idx = 0): BattlePokemon => scenario.state.playerTeam()[idx];
const foeMon = (scenario: Scenario, idx = 0): BattlePokemon => scenario.state.opponentTeam()[idx];

/** Damage the engine must have dealt for one scripted hit (roll value 0.5). */
function expectedDamage(
  attacker: BattlePokemon,
  defender: BattlePokemon,
  used: Move,
  mods: { powerMult?: number } = {},
): number {
  return calc.calculateDamage(attacker, defender, used, mods, damageRoll(() => 0.5));
}

describe('field effects (Gen 8) - engine scenarios', () => {
  describe('Trick Room', () => {
    // Mewtwo (base 130 Spe) against a frail slow Snorlax (base 30, 4 HP):
    // whoever strikes first decides whether the other side ever acts.
    it('reverses the Speed order within the priority brackets; the turn of use counts (-7, so it moves last)', async () => {
      const scenario = new ScenarioBuilder()
        .singles()
        .rng(...ties(), ...ties(), ...hit(), ...hit()) // t1 ties; t2 ties, Snorlax's hit, Mewtwo's KO hit
        .player({
          mons: [{ dexId: 150, moves: ['trickroom', 'tackle', 'splash'] }],
          script: [useMove('trickroom'), useMove('tackle')],
        })
        .opponent({ mons: [{ dexId: 143, moves: ['tackle', 'splash'], maxHp: 4 }], script: [useMove('splash'), useMove('tackle')] })
        .calc(calc)
        .build();

      await expectAsync(scenario.run()).toBeResolvedTo('win');
      scenario.assertRngExhausted();

      // Turn 2 under Trick Room: the slow Snorlax hit FIRST (Mewtwo is hurt),
      // then Mewtwo's tackle knocked it out.
      const mewtwo = playerMon(scenario);
      const snorlaxTackle = expectedDamage(foeMon(scenario, 0), mewtwo, move('tackle'));
      expect(mewtwo.currentHp).toBe(mewtwo.maxHp - snorlaxTackle);
      expect(foeMon(scenario).currentHp).toBe(0);
      expect(scenario.logKeys).toContain('battle.log.trickRoom.start');
    });

    it('priority still wins under Trick Room', async () => {
      const scenario = new ScenarioBuilder()
        .singles()
        .rng(...ties(), ...ties(), ...hit()) // t1 ties; t2 ties, Quick Attack's hit
        .player({
          mons: [{ dexId: 150, moves: ['trickroom', 'quickattack', 'splash'] }],
          script: [useMove('trickroom'), useMove('quickattack')],
        })
        .opponent({ mons: [{ dexId: 143, moves: ['tackle', 'splash'], maxHp: 4 }], script: [useMove('splash'), useMove('tackle')] })
        .calc(calc)
        .build();

      await expectAsync(scenario.run()).toBeResolvedTo('win');
      scenario.assertRngExhausted();

      // Quick Attack (+1) still goes first even though Trick Room favours the
      // slow Snorlax: Mewtwo knocked it out before it could act.
      expect(playerMon(scenario).currentHp).toBe(playerMon(scenario).maxHp);
      expect(foeMon(scenario).currentHp).toBe(0);
    });

    it('using it again ends it, and the order goes back to normal', async () => {
      const scenario = new ScenarioBuilder()
        .singles()
        .rng(
          ...ties(), ...hit(), // t1: ties, the foe's tackle
          ...ties(), ...hit(), // t2: ties, the foe's tackle (Trick Room still favours it)
          ...ties(), ...hit(), // t3: ties, Mewtwo's KO hit
        )
        .player({
          mons: [{ dexId: 150, moves: ['trickroom', 'tackle', 'splash'] }],
          script: [useMove('trickroom'), useMove('trickroom'), useMove('tackle')],
        })
        .opponent({ mons: [{ dexId: 143, moves: ['tackle', 'splash'], maxHp: 4 }], script: [useMove('tackle'), useMove('tackle'), useMove('tackle')] })
        .calc(calc)
        .build();

      await expectAsync(scenario.run()).toBeResolvedTo('win');
      scenario.assertRngExhausted();

      // Turn 1: the foe's tackle went first (Trick Room itself is -7). Turn 2:
      // the second Trick Room removed the old one - but only after the foe,
      // still favoured, hit again. Turn 3: normal order, fast Mewtwo struck
      // first and knocked the foe out before it acted.
      const mewtwo = playerMon(scenario);
      const snorlaxTackle = expectedDamage(foeMon(scenario, 0), mewtwo, move('tackle'));
      expect(mewtwo.currentHp).toBe(mewtwo.maxHp - 2 * snorlaxTackle);
      expect(scenario.logKeys.filter((k) => k === 'battle.log.trickRoom.start').length).toBe(1);
      expect(scenario.logKeys).toContain('battle.log.trickRoom.end');
      expect(scenario.state.trickRoom()).toBeNull();
    });

    it('lasts 5 turns counting the turn it was set', async () => {
      const rng: number[] = [];
      for (let t = 0; t < 5; t++) rng.push(...ties(), ...hit()); // t1-t5: ties + the foe's hit (it goes first throughout)
      rng.push(...ties(), ...hit()); // t6: ties + Mewtwo's KO hit
      const scenario = new ScenarioBuilder()
        .singles()
        .rng(...rng)
        .player({
          mons: [{ dexId: 150, moves: ['trickroom', 'tackle', 'splash'] }],
          script: [useMove('trickroom'), useMove('splash'), useMove('splash'), useMove('splash'), useMove('splash'), useMove('tackle')],
        })
        .opponent({
          mons: [{ dexId: 143, moves: ['tackle', 'splash'], maxHp: 4 }],
          script: Array.from({ length: 6 }, () => useMove('tackle')),
        })
        .calc(calc)
        .build();

      await expectAsync(scenario.run()).toBeResolvedTo('win');
      scenario.assertRngExhausted();

      // Trick Room ended at the end of turn 5, so turn 6 is back to normal
      // order: the fast Mewtwo struck first. Turns 1-5 all belonged to the
      // slow foe (turn 1 because -7 moves last, turns 2-5 reversed).
      const mewtwo = playerMon(scenario);
      const snorlaxTackle = expectedDamage(foeMon(scenario, 0), mewtwo, move('tackle'));
      expect(mewtwo.currentHp).toBe(mewtwo.maxHp - 5 * snorlaxTackle);
      expect(scenario.logKeys).toContain('battle.log.trickRoom.end');
      expect(scenario.state.trickRoom()).toBeNull();
    });
  });

  describe('Tailwind', () => {
    // Charizard (base 100 Spe) against a frail fast Mewtwo (base 130, 4 HP):
    // only Tailwind's ×2 lifts Charizard above it.
    it('doubles the Speed of the side that used it, counting the turn of use', async () => {
      const scenario = new ScenarioBuilder()
        .singles()
        .rng(...ties(), ...hit(), ...ties(), ...hit()) // t1: ties + Mewtwo's hit; t2: ties + Charizard's KO hit
        .player({
          mons: [{ dexId: 6, moves: ['tailwind', 'tackle', 'splash'] }],
          script: [useMove('tailwind'), useMove('tackle')],
        })
        .opponent({ mons: [{ dexId: 150, moves: ['tackle', 'splash'], maxHp: 4 }], script: [useMove('tackle'), useMove('tackle')] })
        .calc(calc)
        .build();

      await expectAsync(scenario.run()).toBeResolvedTo('win');
      scenario.assertRngExhausted();

      // Turn 1: the faster foe struck first. Turn 2: Tailwind doubled
      // Charizard above Mewtwo, so it knocked the foe out before it acted.
      const charizard = playerMon(scenario);
      const mewtwoTackle = expectedDamage(foeMon(scenario, 0), charizard, move('tackle'));
      expect(charizard.currentHp).toBe(charizard.maxHp - mewtwoTackle);
      expect(foeMon(scenario).currentHp).toBe(0);
      expect(scenario.logKeys).toContain('battle.log.tailwind.start');
      expect(scenario.state.tailwind().player).toBeGreaterThan(0);
    });

    it('fails while the side\'s own Tailwind still blows, and ends after 4 turns', async () => {
      const rng: number[] = [];
      for (let t = 0; t < 5; t++) rng.push(...ties()); // five turns of tie rolls
      rng.push(...hit()); // turn 5: Gengar's KO hit
      const scenario = new ScenarioBuilder()
        .singles()
        .rng(...rng)
        .player({
          mons: [{ dexId: 94, moves: ['tailwind', 'tackle', 'splash'], ability: 'levitate' }],
          script: [useMove('tailwind'), useMove('tailwind'), useMove('splash'), useMove('splash'), useMove('tackle')],
        })
        .opponent({
          mons: [{ dexId: 150, moves: ['tackle', 'splash'], maxHp: 4 }],
          script: Array.from({ length: 5 }, () => useMove('splash')),
        })
        .calc(calc)
        .build();

      await expectAsync(scenario.run()).toBeResolvedTo('win');
      scenario.assertRngExhausted();

      // The second Tailwind failed (one start line only); after turn 4 the
      // wind is over and turn 5 is the fast foe's again - but it splashes, so
      // Gengar's tackle ends the battle.
      expect(scenario.logKeys.filter((k) => k === 'battle.log.tailwind.start').length).toBe(1);
      expect(scenario.logKeys).toContain('battle.log.failed');
      expect(scenario.logKeys).toContain('battle.log.tailwind.end');
      expect(scenario.state.tailwind().player).toBe(0);
      expect(foeMon(scenario).currentHp).toBe(0);
    });
  });

  describe('terrains', () => {
    // The frail attacker pattern: turn 1 sets the terrain, turn 2 measures
    // the move, turn 3 the bulky foe's tackle ends the battle (a scripted
    // battle only stops when it is decided).
    it('Electric Terrain boosts a grounded attacker\'s Electric move by the sim\'s 5325/4096', async () => {
      const scenario = new ScenarioBuilder()
        .singles()
        .rng(
          ...ties(), // t1: both set up
          ...ties(), ...hit(), 0.5, // t2: Thunderbolt's accuracy, no-crit, damage, par-secondary roll (misses)
          ...ties(), ...hit(), // t3: the foe's tackle ends the frail attacker
        )
        .player({
          // Lightning Rod, not Static: the tackle's contact must not roll a paralysis.
          mons: [{ dexId: 25, moves: ['electricterrain', 'thunderbolt', 'splash'], maxHp: 20, ability: 'lightningrod' }],
          script: [useMove('electricterrain'), useMove('thunderbolt'), useMove('splash')],
        })
        .opponent({
          mons: [{ dexId: 143, moves: ['splash', 'tackle'], maxHp: 3000 }],
          script: [useMove('splash'), useMove('splash'), useMove('tackle')],
        })
        .calc(calc)
        .build();

      await expectAsync(scenario.run()).toBeResolvedTo('loss');
      scenario.assertRngExhausted();

      const pikachu = playerMon(scenario);
      const snorlax = foeMon(scenario);
      const expected = expectedDamage(pikachu, snorlax, move('thunderbolt'), { powerMult: 5325 / 4096 });
      expect(snorlax.currentHp).toBe(snorlax.maxHp - expected);
      expect(snorlax.status.major).toBeNull(); // the par secondary missed its roll
      expect(scenario.logKeys).toContain('battle.log.terrain.start');
      expect(scenario.state.terrain()).toEqual({ kind: 'electricterrain', turns: TERRAIN_TURNS - 2 });
    });

    it('Electric Terrain keeps a grounded Pokémon awake: Spore fails on it, a Flying type still sleeps', async () => {
      const build = async (playerTypes: { dexId: number; ability?: 'levitate' }) => {
        const scenario = new ScenarioBuilder()
          .singles()
          .rng(
            ...ties(), // t1
            ...ties(), ...statusHit(), // t2: Spore's accuracy (the block costs no roll)
            ...ties(), ...hit(), // t3: the foe's tackle
          )
          .player({
            mons: [{ ...playerTypes, moves: ['electricterrain', 'splash'], maxHp: 20 }],
            script: [useMove('electricterrain'), useMove('splash'), useMove('splash')],
          })
          .opponent({
            mons: [{ dexId: 151, moves: ['spore', 'tackle', 'splash'], maxHp: 3000 }],
            script: [useMove('splash'), useMove('spore'), useMove('tackle')],
          })
          .calc(calc)
          .build();
        await scenario.run();
        return scenario;
      };

      // Snorlax (no Flying type, no balloon, no Levitate): grounded, protected.
      const grounded = await build({ dexId: 143 });
      grounded.assertRngExhausted();
      expect(playerMon(grounded).status.major).toBeNull();
      expect(grounded.logKeys).toContain('battle.log.noEffect');
      expect(grounded.state.outcome()).toBe('loss');

      // Charizard (Fire/Flying): airborne, the terrain does not reach it.
      const airborne = new ScenarioBuilder()
        .singles()
        .rng(
          ...ties(), // t1
          ...ties(), ...statusHit(), 0.5, 0.5, // t2: Spore's accuracy + damage roll + infliction roll + sleep length
          ...ties(), // t3: the sleeping Charizard can't act; ties only
          ...ties(), ...hit(), // t4: the foe's tackle (after the wake-up roll below)
        )
        .player({
          mons: [{ dexId: 6, moves: ['electricterrain', 'splash'], maxHp: 20 }],
          script: [useMove('electricterrain'), useMove('splash'), useMove('splash'), useMove('splash')],
        })
        .opponent({
          mons: [{ dexId: 151, moves: ['spore', 'tackle', 'splash'], maxHp: 3000 }],
          script: [useMove('splash'), useMove('spore'), useMove('splash'), useMove('tackle')],
        })
        .calc(calc)
        .build();
      await airborne.run();
      expect(playerMon(airborne).status.major).toBe('slp');
      expect(airborne.logKeys).toContain('battle.log.status.inflict.slp');
    });

    it('Electric Terrain makes Rest fail outright on a grounded user (no sleep, no heal)', async () => {
      const scenario = new ScenarioBuilder()
        .singles()
        .rng(
          ...ties(), // t1
          ...ties(), // t2: Rest is blocked before it does anything (no rolls)
          ...ties(), ...hit(), // t3: the foe's tackle
        )
        .player({
          mons: [{ dexId: 143, moves: ['electricterrain', 'rest', 'splash'], maxHp: 20, currentHp: 5 }],
          script: [useMove('electricterrain'), useMove('rest'), useMove('splash')],
        })
        .opponent({
          mons: [{ dexId: 151, moves: ['splash', 'tackle'], maxHp: 3000 }],
          script: [useMove('splash'), useMove('splash'), useMove('tackle')],
        })
        .calc(calc)
        .build();

      await expectAsync(scenario.run()).toBeResolvedTo('loss');
      scenario.assertRngExhausted();

      // Rest failed outright: no heal line, no sleep - the hurt user kept its
      // HP until the foe's tackle knocked it out on turn 3.
      expect(scenario.logKeys).toContain('battle.log.failed');
      expect(scenario.logKeys).not.toContain('battle.log.selfHeal');
      expect(playerMon(scenario).status.major).toBeNull();
    });

    it('Grassy Terrain halves Earthquake against a grounded defender (its end-of-turn heal still applies)', async () => {
      const scenario = new ScenarioBuilder()
        .singles()
        .rng(
          ...ties(), // t1
          ...ties(), ...hit(), // t2: Earthquake's accuracy, no-crit, damage
          ...ties(), ...hit(), // t3: the foe's tackle ends the frail attacker
        )
        .player({
          mons: [{ dexId: 6, moves: ['grassyterrain', 'earthquake', 'splash'], maxHp: 20 }],
          script: [useMove('grassyterrain'), useMove('earthquake'), useMove('splash')],
        })
        .opponent({
          mons: [{ dexId: 143, moves: ['splash', 'tackle'], maxHp: 320 }],
          script: [useMove('splash'), useMove('splash'), useMove('tackle')],
        })
        .calc(calc)
        .build();

      await expectAsync(scenario.run()).toBeResolvedTo('loss');
      scenario.assertRngExhausted();

      // The Earthquake was halved (the defender is grounded); the terrain's
      // end-of-turn heal then restored 1/16 of the grounded foe's max HP.
      const charizard = playerMon(scenario); // the attacker's own groundedness is irrelevant here
      const snorlax = foeMon(scenario);
      const expected = expectedDamage(charizard, snorlax, move('earthquake'), { powerMult: 0.5 });
      expect(snorlax.currentHp).toBe(snorlax.maxHp - expected + grassyTerrainHeal(snorlax));
      expect(scenario.logKeys).toContain('battle.log.terrain.start');
      expect(scenario.logKeys).toContain('battle.log.terrain.grassyHeal');
    });

    it('Grassy Terrain heals a grounded Pokémon 1/16 at the end of the turn; an airborne one gets nothing', async () => {
      const build = async (grounded: boolean) => {
        const scenario = new ScenarioBuilder()
          .singles()
          .rng(
            ...ties(), // t1
            ...ties(), ...hit(), // t2: the foe's tackle (the heal happened at the end of t1)
          )
          .player({
            mons: [
              {
                dexId: grounded ? 143 : 6, // Snorlax is grounded; Charizard (Fire/Flying) is not
                moves: ['grassyterrain', 'splash'],
                maxHp: 20,
                currentHp: 5,
              },
            ],
            script: [useMove('grassyterrain'), useMove('splash')],
          })
          .opponent({
            mons: [{ dexId: 151, moves: ['splash', 'tackle'], maxHp: 3000 }],
            script: [useMove('splash'), useMove('tackle')],
          })
          .calc(calc)
          .build();
        await scenario.run();
        return scenario;
      };

      const healed = await build(true);
      healed.assertRngExhausted();
      expect(healed.logKeys).toContain('battle.log.terrain.grassyHeal');

      const airborne = await build(false);
      airborne.assertRngExhausted();
      expect(airborne.logKeys).not.toContain('battle.log.terrain.grassyHeal');
    });

    it('Misty Terrain shields a grounded defender from Toxic and halves Dragon moves against it', async () => {
      const scenario = new ScenarioBuilder()
        .singles()
        .rng(
          ...ties(), // t1
          ...ties(), ...statusHit(), // t2: Toxic's accuracy (the block costs no roll)
          ...ties(), ...hit(), // t3: Dragon Claw's accuracy, no-crit, damage
          ...ties(), ...hit(), // t4: the foe's tackle
        )
        .player({
          mons: [{ dexId: 150, moves: ['mistyterrain', 'toxic', 'dragonclaw', 'splash'], maxHp: 20 }],
          script: [useMove('mistyterrain'), useMove('toxic'), useMove('dragonclaw'), useMove('splash')],
        })
        .opponent({
          // Thick Fat, not Immunity: the terrain must be what keeps the poison off.
          mons: [{ dexId: 143, moves: ['splash', 'tackle'], maxHp: 3000, ability: 'thickfat' }],
          script: [useMove('splash'), useMove('splash'), useMove('splash'), useMove('tackle')],
        })
        .calc(calc)
        .build();

      await expectAsync(scenario.run()).toBeResolvedTo('loss');
      scenario.assertRngExhausted();

      const mewtwo = playerMon(scenario);
      const snorlax = foeMon(scenario); // grounded: no poison, halved Dragon Claw
      expect(snorlax.status.major).toBeNull();
      expect(scenario.logKeys).toContain('battle.log.noEffect');
      const expected = expectedDamage(mewtwo, snorlax, move('dragonclaw'), { powerMult: 0.5 });
      expect(snorlax.currentHp).toBe(snorlax.maxHp - expected);
    });

    it('a new terrain replaces the old one; the same terrain again fails; a terrain ends after 5 turns', async () => {
      const rng: number[] = [];
      for (let t = 0; t < 7; t++) rng.push(...ties()); // seven turns of tie rolls
      rng.push(...hit()); // turn 7: Gengar's KO hit
      const scenario = new ScenarioBuilder()
        .singles()
        .rng(...rng)
        .player({
          mons: [{ dexId: 94, moves: ['electricterrain', 'mistyterrain', 'tackle', 'splash'], ability: 'levitate' }],
          script: [
            useMove('electricterrain'),
            useMove('mistyterrain'), // replaces Electric silently
            useMove('mistyterrain'), // same terrain: fails
            useMove('splash'),
            useMove('splash'),
            useMove('splash'),
            useMove('tackle'),
          ],
        })
        .opponent({
          mons: [{ dexId: 143, moves: ['tackle', 'splash'], maxHp: 4 }],
          script: Array.from({ length: 7 }, () => useMove('splash')),
        })
        .calc(calc)
        .build();

      await expectAsync(scenario.run()).toBeResolvedTo('win');
      scenario.assertRngExhausted();

      expect(scenario.logKeys.filter((k) => k === 'battle.log.terrain.start').length).toBe(2);
      expect(scenario.logKeys).toContain('battle.log.failed'); // the third cast (same terrain)
      // Misty was set on turn 2, so it ends at the end of turn 6 - one end
      // line, and Electric's replacement logged none (the sim is silent there).
      expect(scenario.logKeys.filter((k) => k === 'battle.log.terrain.end').length).toBe(1);
      expect(scenario.logKeys).toContain('battle.log.terrain.end');
      expect(scenario.state.terrain()).toBeNull();
    });

    it('Misty Terrain also blocks the poison of Toxic Spikes on a grounded switch-in', async () => {
      const scenario = new ScenarioBuilder()
        .singles()
        .rng(
          ...ties(), // t1: the player's terrain, the foe's Toxic Spikes
          ...ties(), // t2: the switch-in (the block costs no roll)
          ...ties(), ...hit(), // t3: the replacement's KO hit
        )
        .player({
          mons: [
            { dexId: 94, moves: ['mistyterrain', 'splash'], ability: 'levitate' },
            { dexId: 143, moves: ['tackle', 'splash'] },
          ],
          script: [useMove('mistyterrain'), switchTo(1), useMove('tackle')],
        })
        .opponent({
          mons: [{ dexId: 3, moves: ['toxicspikes', 'splash'], maxHp: 4 }],
          script: [useMove('toxicspikes'), useMove('splash'), useMove('splash')],
        })
        .calc(calc)
        .build();

      await expectAsync(scenario.run()).toBeResolvedTo('win');
      scenario.assertRngExhausted();

      // The Snorlax switching in on turn 3 is grounded, so the layer's poison
      // is blocked by the misty field.
      expect(playerMon(scenario, 1).status.major).toBeNull();
      expect(scenario.state.conditionsOf('player').toxicSpikes).toBe(1);
      expect(scenario.logKeys).not.toContain('battle.log.status.inflict.psn');
    });
  });

  describe('residual order (doc §5.6, @pkmn/sim priorities)', () => {
    it('Grassy heal (5.2) fires before Leftovers (5.4), burn (9/10) and a Ghost\'s Curse (12)', async () => {
      const scenario = new ScenarioBuilder()
        .singles()
        .rng(
          ...ties(), // t1: ties only - Curse goes through its own path and rolls nothing
          ...ties(), ...hit(), 0.5, // t2: ties + Crunch's accuracy, no-crit, damage, def-drop secondary (misses)
        )
        .player({
          mons: [
            {
              // Snorlax: grounded, burned, holding Leftovers, hurt - all
              // four end-of-turn effects overlap on it.
              dexId: 143,
              moves: ['grassyterrain', 'crunch', 'splash'],
              item: 'leftovers',
              status: { major: 'brn' },
              maxHp: 320,
              currentHp: 100,
            },
          ],
          script: [useMove('grassyterrain'), useMove('crunch')],
        })
        .opponent({
          mons: [{ dexId: 94, moves: ['curse', 'splash'], maxHp: 4, ability: 'levitate' }],
          script: [useMove('curse'), useMove('splash')],
        })
        .calc(calc)
        .build();

      await expectAsync(scenario.run()).toBeResolvedTo('win');
      scenario.assertRngExhausted();

      const snorlax = playerMon(scenario);
      const sixteenth = grassyTerrainHeal(snorlax);
      // End of turn 1, in the reference's order: +1/16 (Grassy Terrain),
      // +1/16 (Leftovers), -1/16 (burn), -1/4 (Curse).
      expect(snorlax.currentHp).toBe(100 + sixteenth + sixteenth - sixteenth - 80);
      const keys = scenario.logKeys;
      const order = [
        keys.indexOf('battle.log.terrain.grassyHeal'),
        keys.indexOf('battle.log.item.leftovers'),
        keys.indexOf('battle.log.status.burnHurt'),
        keys.indexOf('battle.log.cursed'),
      ];
      expect(order.every((i) => i >= 0)).toBeTrue();
      expect(order).toEqual([...order].sort((a, b) => a - b));
      expect(foeMon(scenario).currentHp).toBe(0); // the crunchy turn-2 KO
    });
  });

  describe('fix round F4 (REVIEW-W3-A findings)', () => {
    // @pkmn/sim probed live: with Reflect + Trick Room set on turn 1, Tailwind
    // and Sandstorm on turn 2, the end of turn 5 logs
    //   [-weather Sandstorm upkeep] + chip  (order 1)
    //   [-sideend Reflect]                    (26, sub 1)
    //   [-sideend move: Tailwind]             (26, sub 5)
    //   [-fieldend move: Trick Room]          (27, sub 1)
    it('a turn where a screen, Tailwind and Trick Room all end plus a sandstorm chip logs in the sim\'s residual order', async () => {
      const scenario = new ScenarioBuilder()
        .singles()
        .rng(
          ...ties(), // t1: the foe's Reflect, then Trick Room (-7 moves last)
          ...ties(), // t2: Tailwind + the foe's Sandstorm
          ...ties(), ...ties(), ...ties(), // t3-t5: splash
          ...ties(), ...hit(), // t6: the foe's tackle KOs the chipped player mon
        )
        .player({
          mons: [{ dexId: 143, moves: ['trickroom', 'tailwind', 'splash'], maxHp: 20 }],
          script: [
            useMove('trickroom'),
            useMove('tailwind'),
            useMove('splash'),
            useMove('splash'),
            useMove('splash'),
            useMove('splash'),
          ],
        })
        .opponent({
          // Hippowdon is Ground-type (sandstorm-immune); Sturdy keeps its
          // default Sand Stream from firing on entry.
          mons: [{ dexId: 450, moves: ['reflect', 'sandstorm', 'splash', 'tackle'], maxHp: 3000, ability: 'sturdy' }],
          script: [
            useMove('reflect'),
            useMove('sandstorm'),
            useMove('splash'),
            useMove('splash'),
            useMove('splash'),
            useMove('tackle'),
          ],
        })
        .calc(calc)
        .build();

      await expectAsync(scenario.run()).toBeResolvedTo('loss');
      scenario.assertRngExhausted();

      const keys = scenario.logKeys;
      // The turn-5 chip is the last sandstorm line; the three countdowns end
      // exactly once, after it, in sub-order: screen (26.1) → Tailwind (26.5)
      // → Trick Room (27.1).
      const lastChip = keys.lastIndexOf('battle.log.weather.sandChip');
      const screenEnd = keys.indexOf('battle.log.screen.end');
      const tailwindEnd = keys.indexOf('battle.log.tailwind.end');
      const trickRoomEnd = keys.indexOf('battle.log.trickRoom.end');
      expect(lastChip).toBeGreaterThanOrEqual(0);
      expect(screenEnd).toBeGreaterThan(lastChip);
      expect(tailwindEnd).toBeGreaterThan(screenEnd);
      expect(trickRoomEnd).toBeGreaterThan(tailwindEnd);
      expect(keys.filter((k) => k === 'battle.log.screen.end').length).toBe(1);
      expect(keys.filter((k) => k === 'battle.log.tailwind.end').length).toBe(1);
      expect(keys.filter((k) => k === 'battle.log.trickRoom.end').length).toBe(1);
      expect(scenario.state.conditionsOf('opponent').reflect).toBe(0);
      expect(scenario.state.tailwind().player).toBe(0);
      expect(scenario.state.trickRoom()).toBeNull();
    });

    // The engine gates every hit on a semi-invulnerable target (no No Guard /
    // Lock-On is modelled), so the sim's "status connects on a mid-Dig target
    // and the terrain does not block it" (probed: No Guard Spore sleeps a
    // mid-Dig Pokémon under Electric Terrain) is pinned at the service seam.
    it('rollInfliction: a terrain blocks a status on a grounded target but not on a semi-invulnerable one', () => {
      const status = new StatusService();
      const wave = move('thunderwave');
      const spore = move('spore');
      const grounded = { types: ['normal'], status: freshStatus() } as BattlePokemon;
      const rolls: number[] = [];
      const rng = () => {
        rolls.push(1);
        return 0.5;
      };
      // Misty blocks Thunder Wave on the grounded target - with no rng draw…
      expect(status.rollInfliction(wave, grounded, 0, rng, { terrain: 'mistyterrain' })).toBeNull();
      expect(rolls.length).toBe(0);
      // …but a semi-invulnerable target (mid Dig / Fly) is not protected.
      expect(status.rollInfliction(wave, grounded, 0, rng, { terrain: 'mistyterrain', targetSemiInvuln: true })).toBe('par');
      expect(rolls.length).toBe(1);
      // Same for Electric Terrain's sleep block.
      expect(status.rollInfliction(spore, grounded, 0, rng, { terrain: 'electricterrain' })).toBeNull();
      expect(status.rollInfliction(spore, grounded, 0, rng, { terrain: 'electricterrain', targetSemiInvuln: true })).toBe('slp');
    });

    it('Grassy Terrain does not heal a Pokémon that is mid-Dig at the end of the turn', async () => {
      const scenario = new ScenarioBuilder()
        .singles()
        .rng(
          ...ties(), // t1: Grassy Terrain + the foe's splash
          ...ties(), // t2: Dig's charge turn (semi-invulnerable from here)
          ...ties(), ...hit(), // t3: Dig's release KO
        )
        .player({
          mons: [{ dexId: 143, moves: ['grassyterrain', 'dig', 'splash'], maxHp: 320, currentHp: 100 }],
          script: [useMove('grassyterrain'), useMove('dig')],
        })
        .opponent({
          mons: [{ dexId: 150, moves: ['splash'], maxHp: 4 }],
          script: [useMove('splash'), useMove('splash'), useMove('splash')],
        })
        .calc(calc)
        .build();

      await expectAsync(scenario.run()).toBeResolvedTo('win');
      scenario.assertRngExhausted();

      const snorlax = playerMon(scenario);
      // Healed once, at the end of turn 1 (+1/16 of 320 = 20); the end of
      // turn 2 skipped it while mid-Dig (the sim's onResidual guard).
      expect(snorlax.currentHp).toBe(120);
      expect(scenario.logKeys.filter((k) => k === 'battle.log.terrain.grassyHeal').length).toBe(1);
      expect(foeMon(scenario).currentHp).toBe(0);
    });
  });

  describe('the field effects travel in the multiplayer battle view', () => {
    it('viewOf carries terrain, Trick Room and Tailwind, and applyView mirrors them back', () => {
      const state = new BattleState(calc);
      expect(viewOf(state).terrain).toBeNull();
      expect(viewOf(state).trickRoom).toBeNull();
      expect(viewOf(state).tailwind).toEqual({ player: 0, opponent: 0 });

      state.setTerrain('grassyterrain');
      state.setTrickRoom();
      state.setTailwind('player');
      const view = viewOf(state);
      expect(view.terrain).toEqual({ kind: 'grassyterrain', turns: TERRAIN_TURNS });
      expect(view.trickRoom).toEqual({ turns: 5 });
      expect(view.tailwind).toEqual({ player: TAILWIND_TURNS, opponent: 0 });

      const guest = new BattleState(calc);
      applyView(guest, { terrain: view.terrain, trickRoom: view.trickRoom, tailwind: view.tailwind });
      expect(guest.terrain()).toEqual(view.terrain);
      expect(guest.trickRoom()).toEqual(view.trickRoom);
      expect(guest.tailwind()).toEqual(view.tailwind);
    });

    it('a guest on the opponent side sees Tailwind mirrored, the field-wide effects unchanged', () => {
      const state = new BattleState(calc);
      state.setTailwind('opponent');
      state.setTerrain('mistyterrain');
      const view = viewOf(state);

      const guest = new Perspective('opponent', () => 'Host');
      const patch = guest.view(view);
      expect(patch.tailwind).toEqual({ player: TAILWIND_TURNS, opponent: 0 }); // own side's wind
      expect(patch.terrain).toEqual({ kind: 'mistyterrain', turns: TERRAIN_TURNS });

      const mirrored = new BattleState(calc);
      applyView(mirrored, patch);
      expect(mirrored.tailwind()).toEqual({ player: TAILWIND_TURNS, opponent: 0 });
      expect(mirrored.terrain()).toEqual({ kind: 'mistyterrain', turns: TERRAIN_TURNS });
      expect(mirrored.conditionsOf('player')).toEqual(freshSideConditions());
    });
  });
});
