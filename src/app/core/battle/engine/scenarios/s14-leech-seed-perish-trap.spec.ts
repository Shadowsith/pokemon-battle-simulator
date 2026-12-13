import { DamageCalcService, damageRoll } from '../../../services/damage-calc.service';
import { freshStatus } from '../../../models/pokemon.model';
import { BattleState } from '../battle-state';
import { applyView, viewOf } from '../battle-view';
import { Perspective } from '../perspective';
import { Scenario, ScenarioBuilder, useMove } from '../testing';

/**
 * S14 - Leech Seed + Perish Song and trapping
 * (docs/battle-logic-check.md §4 "Missing tactics" rows). Expected values
 * follow @pkmn/sim Gen 8 (probed live: Leech Seed drains 1/8 of the seeded
 * Pokémon's max HP at residual order 8 and heals the Pokémon standing at the
 * seeder's position - not the seeder itself - by what was actually drained;
 * Grass is immune, a Substitute blocks the seeding, Rapid Spin shakes it off,
 * Baton Pass carries it and a normal switch clears it; Perish Song gives
 * every field Pokémon the counter 3, ticks at residual order 24, logs the
 * count each turn and faints the Pokémon at 0, switching clears the count
 * and Baton Pass carries it; Mean Look / Block trap the target until the
 * trapper leaves the field, fail against Ghost types (Gen 6+), against an
 * already-trapped target, and never stop a pivot or Baton Pass) - never the
 * engine's own output.
 *
 * rng: one tie draw per action at the start of each round; a connecting
 * status move draws accuracy plus the damage-roll artifact; a connecting
 * damaging move draws accuracy, crit and damage roll plus one draw per
 * secondary that can fire (Body Slam's paralysis roll, Rapid Spin's Speed
 * boost); self moves (Splash, Substitute, Soft-Boiled, Perish Song) and
 * moves failing their own gate (an immunity, a Substitute, an
 * already-taunted / trapped / seeded target) draw nothing.
 */

const calc = new DamageCalcService();

const ties = (n = 2): number[] => Array.from({ length: n }, () => 0.5);
const statusHit = (): number[] => [0.5, 0.5];
const hit = (): number[] => [0.5, 0.99, 0.5];
/** A damaging move whose secondary can fire (its chance roll is drawn too). */
const hitPlus = (): number[] => [...hit(), 0.5];

const expected = (
  attacker: Parameters<DamageCalcService['calculateDamage']>[0],
  defender: Parameters<DamageCalcService['calculateDamage']>[1],
  used: Parameters<DamageCalcService['calculateDamage']>[2],
): number => calc.calculateDamage(attacker, defender, used, {}, damageRoll(() => 0.5));

const P0 = { side: 'player' as const, pos: 0 as const };
const O0 = { side: 'opponent' as const, pos: 0 as const };

describe('S14 Leech Seed, Perish Song and trapping (Gen 8 scenarios)', () => {
  it('Leech Seed drains 1/8 of max HP (at most what is left) and heals the seeder', async () => {
    const scenario = new ScenarioBuilder()
      .singles()
      .rng(...ties(), ...statusHit(), ...hitPlus())
      .player({ mons: [{ dexId: 145, moves: ['leechseed', 'tackle'] }], script: [useMove('leechseed')] })
      .opponent({ mons: [{ dexId: 143, moves: ['bodyslam'], currentHp: 30 }] })
      .calc(calc)
      .build();
    const seeder = scenario.state.playerTeam()[0];
    const bodyslam = expected(scenario.state.opponentTeam()[0], seeder, scenario.state.opponentMovesets()[0][0]);
    const outcome = await scenario.run();
    scenario.assertRngExhausted();

    // The seed drained exactly the 30 HP left (1/8 of 461 would be 57) and
    // handed them to the seeder.
    expect(scenario.state.opponentTeam()[0].currentHp).toBe(0);
    expect(scenario.state.playerTeam()[0].currentHp).toBe(seeder.maxHp - bodyslam + 30);
    expect(scenario.logKeys).toContain('battle.log.leechSeed.start');
    expect(scenario.logKeys).toContain('battle.log.leechSeed.drain');
    expect(scenario.logKeys).toContain('battle.log.leechSeed.heal');
    expect(outcome).toBe('win');
  });

  it('after the seeder switched out, the drain heals the Pokémon at its position', async () => {
    const scenario = new ScenarioBuilder()
      .singles()
      .rng(
        ...ties(), ...statusHit(), ...hitPlus(), // t1: seed lands, Body Slam hits Zapdos
        ...ties(), ...hitPlus(), // t2: the switch, Body Slam hits Blissey
        ...ties(), ...hitPlus(), // t3: splash, Body Slam hits Blissey again
      )
      .player({
        mons: [
          { dexId: 145, moves: ['leechseed', 'tackle'] },
          { dexId: 242, moves: ['splash', 'softboiled'], maxHp: 1000 },
        ],
        script: [useMove('leechseed'), (req) => ({ kind: 'switch', to: req.switches[0] }), useMove('splash')],
      })
      .opponent({ mons: [{ dexId: 143, moves: ['bodyslam'], currentHp: 120 }] })
      .calc(calc)
      .build();
    const foe = scenario.state.opponentTeam()[0];
    const taker = scenario.state.playerTeam()[1];
    const outcome = await scenario.run();
    scenario.assertRngExhausted();

    // The foe counts down 120 -> 63 -> 6 -> 0 across the three turn ends;
    // the heals (57, then the last 6) go to whoever stands at the seeder's
    // position - Blissey from turn 2 on.
    expect(scenario.state.opponentTeam()[0].currentHp).toBe(0);
    expect(scenario.state.activePlayer()[0]).toBe(1);
    const slam = expected(foe, taker, scenario.state.opponentMovesets()[0][0]);
    expect(scenario.state.playerTeam()[1].currentHp).toBe(taker.maxHp - 2 * slam + 57 + 6);
    expect(scenario.logKeys.filter((k) => k === 'battle.log.leechSeed.heal').length).toBe(3);
    expect(outcome).toBe('win');
  });

  it('Grass types are immune, a Substitute blocks the seeding, a seeded target lets it fail', async () => {
    // Grass immunity: the move shows no effect and draws nothing.
    const immune = new ScenarioBuilder()
      .singles()
      .rng(...ties(), ...ties(), ...hit())
      .player({
        mons: [{ dexId: 145, moves: ['leechseed', 'thunderbolt'] }],
        script: [useMove('leechseed'), useMove('thunderbolt')],
      })
      .opponent({ mons: [{ dexId: 114, moves: ['splash'], currentHp: 1 }] })
      .calc(calc)
      .build();
    await immune.run();
    immune.assertRngExhausted();
    expect(immune.state.seededBy(O0)).toBeNull();
    expect(immune.logKeys).toContain('battle.log.noEffect');

    // A Substitute in front of the target blocks the seeding (Leech Seed
    // carries no `bypasssub`), and keeps blocking while it stands. The sub
    // user is faster than the seeder, so the doll is up before the seed.
    const subbed = new ScenarioBuilder()
      .singles()
      .rng(
        ...ties(), ...ties(), // t1+t2: the tie draws only (Substitute, Splash and the blocked seeds draw nothing)
        ...ties(), ...hit(), // t3: Thunderbolt breaks the doll (no secondary roll behind a doll)
        ...ties(), ...hit(), // t4: Thunderbolt ends it
      )
      .player({
        mons: [{ dexId: 143, moves: ['leechseed', 'thunderbolt'] }],
        script: [useMove('leechseed'), useMove('leechseed'), useMove('thunderbolt'), useMove('thunderbolt')],
      })
      .opponent({
        mons: [{ dexId: 145, moves: ['substitute', 'splash'], maxHp: 40, currentHp: 40 }],
        script: [useMove('substitute'), useMove('splash'), useMove('splash'), useMove('splash')],
      })
      .calc(calc)
      .build();
    const subbedOutcome = await subbed.run();
    subbed.assertRngExhausted();
    expect(subbed.state.seededBy(O0)).toBeNull();
    expect(subbed.logKeys.filter((k) => k === 'battle.log.failed').length).toBe(2);
    expect(subbedOutcome).toBe('win');

    // An already-seeded target lets a second seed fail (Gen 8).
    const seeded = new ScenarioBuilder()
      .singles()
      .rng(...ties(), ...statusHit(), ...ties())
      .player({
        mons: [{ dexId: 145, moves: ['leechseed', 'thunderbolt'] }],
        script: [useMove('leechseed'), useMove('leechseed')],
      })
      .opponent({ mons: [{ dexId: 143, moves: ['splash'], currentHp: 65 }] })
      .calc(calc)
      .build();
    const seededOutcome = await seeded.run();
    seeded.assertRngExhausted();
    expect(seeded.logKeys).toContain('battle.log.leechSeed.start'); // the first seed landed
    expect(seeded.logKeys).toContain('battle.log.failed'); // the second one was rejected
    expect(seeded.logKeys.filter((k) => k === 'battle.log.leechSeed.drain').length).toBe(2); // it kept draining
    expect(seededOutcome).toBe('win'); // the second drain took the last 8 HP
  });

  it('Rapid Spin shakes off a Leech Seed', async () => {
    const scenario = new ScenarioBuilder()
      .singles()
      .rng(...ties(), ...hitPlus()) // Rapid Spin also draws for its Speed boost
      .player({ mons: [{ dexId: 121, moves: ['rapidspin', 'tackle'] }], script: [useMove('rapidspin')] })
      .opponent({ mons: [{ dexId: 143, moves: ['splash'], currentHp: 1 }] })
      .calc(calc)
      .build();
    scenario.state.leechSeed(P0, O0);
    const outcome = await scenario.run();
    scenario.assertRngExhausted();

    expect(scenario.state.seededBy(P0)).toBeNull();
    expect(scenario.logKeys).toContain('battle.log.leechSeed.spin');
    expect(scenario.logKeys).not.toContain('battle.log.leechSeed.drain');
    expect(outcome).toBe('win');
  });

  it('Perish Song counts 3, 2, 1 and faints at 0; switching out clears the count', async () => {
    const scenario = new ScenarioBuilder()
      .singles()
      .rng(...ties(8))
      .player({
        mons: [
          { dexId: 277, moves: ['perishsong', 'splash'] },
          { dexId: 277, moves: ['splash'] },
        ],
        script: [
          useMove('perishsong'),
          (req) => ({ kind: 'switch', to: req.switches[0] }),
          useMove('splash'),
          useMove('splash'),
        ],
      })
      .opponent({ mons: [{ dexId: 143, moves: ['splash'] }] })
      .calc(calc)
      .build();
    const outcome = await scenario.run();
    scenario.assertRngExhausted();

    // The singer switched out on turn 2 (its count cleared), so only the foe
    // counted down: both counts at the end of turn 1, then the foe alone.
    expect(scenario.state.opponentTeam()[0].currentHp).toBe(0);
    expect(outcome).toBe('win');
    expect(scenario.state.perishOf(P0)).toBe(0); // the taker never counted
    expect(scenario.logKeys.filter((k) => k === 'battle.log.perishSong.count').length).toBe(4);
    expect(scenario.logKeys).toContain('battle.log.perishSong.faint');
    expect(scenario.logKeys).toContain('battle.log.perishSong.start');
  });

  it('both last Pokémon reach Perish 0 in the same end-of-turn: the slower one faints last and wins', async () => {
    // @pkmn/sim Gen 8 (verified live): both counts hit 0 in the same
    // residual, which processes in Speed order - the faster Pokémon faints
    // FIRST, the slower one LAST, and the side of the Pokémon that fainted
    // last wins (`checkWin` passes the last faint's side to `win`; there is
    // no tie in Gen 5+). Probed with a fast Electrode against a slow
    // Machamp: `|faint| Electrode`, `|faint| Machamp`, `|win| p2` - the
    // player (fast) loses. The slow singer mirror ends `|win| p1`.
    const scenario = new ScenarioBuilder()
      .singles()
      .rng(...ties(8)) // four turns, two tie draws each; Splash and Perish Song draw nothing
      .player({
        mons: [{ dexId: 101, moves: ['perishsong', 'splash'] }], // Electrode (140 Speed) > Machamp (55)
        script: [useMove('perishsong'), useMove('splash'), useMove('splash'), useMove('splash')],
      })
      .opponent({ mons: [{ dexId: 68, moves: ['splash', 'tackle'] }] })
      .calc(calc)
      .build();
    const outcome = await scenario.run();
    scenario.assertRngExhausted();

    expect(outcome).toBe('loss'); // the fast player fainted first, the slow foe last
    expect(scenario.state.playerTeam()[0].currentHp).toBe(0);
    expect(scenario.state.opponentTeam()[0].currentHp).toBe(0);
    expect(scenario.state.faintOrder).toEqual(['p0', 'o0']); // the residual (Speed) order decides
    // both counted together: 3, 2, 1 for each Pokémon, then the two faints
    expect(scenario.logKeys.filter((k) => k === 'battle.log.perishSong.count').length).toBe(6);
    expect(scenario.logKeys.filter((k) => k === 'battle.log.perishSong.faint').length).toBe(2);
  });

  it('Mean Look traps the foe: no switches offered until the trapper leaves', async () => {
    const scenario = new ScenarioBuilder()
      .singles()
      .seed('s13-mean-look')
      .player({
        mons: [
          { dexId: 145, moves: ['meanlook', 'tackle'] },
          { dexId: 145, moves: ['tackle'] },
        ],
        script: [useMove('meanlook'), (req) => ({ kind: 'switch', to: req.switches[0] })],
      })
      .opponent({
        mons: [
          { dexId: 143, moves: ['bodyslam'] },
          { dexId: 143, moves: ['splash'] },
        ],
      })
      .calc(calc)
      .build();
    await scenario.run();

    expect(scenario.logKeys).toContain('battle.log.trap.start');
    // Turn 2: the trapped foe is offered no reserves while the trapper stands.
    const requests = scenario.sides.opponent.requests;
    expect(requests.length).toBeGreaterThanOrEqual(3);
    expect(requests[1][0].switches).toEqual([]);
    // Turn 3: the trapper switched out on turn 2, so the trap has ended and
    // the reserves are offered again.
    expect(requests[2][0].switches.length).toBeGreaterThan(0);
  });

  it('Mean Look fails against a Ghost type and against a trapped target', async () => {
    // Ghost types are immune to trapping (Gen 6+): the move fails.
    const ghost = new ScenarioBuilder()
      .singles()
      .rng(...ties(), ...ties(), ...hit())
      .player({
        mons: [{ dexId: 145, moves: ['meanlook', 'thunderbolt'] }],
        script: [useMove('meanlook'), useMove('thunderbolt')],
      })
      .opponent({ mons: [{ dexId: 94, moves: ['splash'], currentHp: 1 }] })
      .calc(calc)
      .build();
    const ghostOutcome = await ghost.run();
    ghost.assertRngExhausted();
    expect(ghost.logKeys).toContain('battle.log.failed');
    expect(ghost.state.isTrapped(O0)).toBe(false);
    expect(ghostOutcome).toBe('win');

    // An already-trapped target lets a second Mean Look fail.
    const again = new ScenarioBuilder()
      .singles()
      .rng(
        ...ties(), ...statusHit(), ...hitPlus(), // t1: Mean Look lands, Body Slam hits
        ...ties(), ...hitPlus(), // t2: Mean Look fails, Body Slam hits
        ...ties(), ...hit(), // t3: Tackle ends it
      )
      .player({
        mons: [{ dexId: 145, moves: ['meanlook', 'tackle'] }],
        script: [useMove('meanlook'), useMove('meanlook'), useMove('tackle')],
      })
      .opponent({ mons: [{ dexId: 143, moves: ['bodyslam'], currentHp: 1 }] })
      .calc(calc)
      .build();
    const againOutcome = await again.run();
    again.assertRngExhausted();
    // Still the first trap: exactly one trap ever started, and only the
    // second Mean Look failed (the target then fainted to the Tackle, which
    // ends the trap with it).
    expect(again.logKeys.filter((k) => k === 'battle.log.trap.start').length).toBe(1);
    expect(again.logKeys.filter((k) => k === 'battle.log.failed').length).toBe(1);
    expect(againOutcome).toBe('win');
  });

  it('a trapped Pokémon still leaves the field with U-turn', async () => {
    const scenario = new ScenarioBuilder()
      .singles()
      .rng(...ties(), ...statusHit(), ...hit()) // t1: Mean Look lands (trap), U-turn hits and pivots
      .player({
        mons: [
          { dexId: 143, moves: ['uturn', 'tackle'] },
          { dexId: 68, moves: ['tackle'] },
        ],
        script: [useMove('uturn'), useMove('tackle')],
      })
      .opponent({
        mons: [{ dexId: 145, moves: ['meanlook', 'bodyslam'], currentHp: 1 }],
        script: [useMove('meanlook')],
      })
      .calc(calc)
      .build();
    const machamp = scenario.state.playerTeam()[1];
    const outcome = await scenario.run();
    scenario.assertRngExhausted();

    // Turn 1: the foe trapped Snorlax before it moved - U-turn still switched
    // out (a pivot is a move, not a commanded switch), and its hit took the
    // trapper's last HP, so the trap ended with the trapper leaving.
    expect(scenario.state.activePlayer()[0]).toBe(1);
    expect(scenario.state.playerTeam()[1].currentHp).toBe(machamp.maxHp); // never touched
    expect(outcome).toBe('win');
    expect(scenario.state.isTrapped(P0)).toBe(false); // the trapper left the field
    expect(scenario.logKeys).toContain('battle.log.trap.start');
  });

  it('five residuals overlap in the reference order: chip, Leftovers, Leech Seed, poison, Perish count', async () => {
    const scenario = new ScenarioBuilder()
      .singles()
      .seed('s13-residual-order')
      .player({ mons: [{ dexId: 143, moves: ['tackle', 'splash'] }], script: [useMove('splash')] })
      .opponent({ mons: [{ dexId: 143, moves: ['splash'] }], script: [useMove('splash')] })
      .calc(calc)
      .build();
    const s = scenario.state;
    s.setWeather('sand');
    s.patchParty('player', 0, { currentHp: 300, item: 'leftovers', status: { ...freshStatus(), major: 'psn' } });
    s.patchParty('opponent', 0, { currentHp: 400 });
    s.leechSeed(P0, O0);
    s.startPerish(P0);
    await scenario.run();

    // @pkmn/sim's residual order: weather chip (1) -> Leftovers (5.4) ->
    // Leech Seed drain + heal (8) -> poison (9) -> Perish Song count (24).
    // Turn 1 is fully scripted (both sides Splash), so its end-of-turn block
    // is exactly this sequence - both Snorlax take the sand chip in one pass.
    const keys = scenario.logKeys;
    const from = keys.indexOf('battle.log.weather.sandChip');
    const to = keys.indexOf('battle.log.perishSong.count');
    expect(keys.slice(from, to + 1)).toEqual([
      'battle.log.weather.sandChip',
      'battle.log.weather.sandChip',
      'battle.log.item.leftovers',
      'battle.log.leechSeed.drain',
      'battle.log.leechSeed.heal',
      'battle.log.status.poisonHurt',
      'battle.log.perishSong.count',
    ]);
  });

  // --- multiplayer view ---------------------------------------------------

  it('the view carries the four volatiles, and applyView / the guest perspective mirror them', () => {
    const host = new BattleState(calc);
    host.startTaunt(P0, 2);
    host.leechSeed(O0, P0);
    host.startPerish(O0);
    host.trap(P0, O0);
    const view = viewOf(host);
    expect(view.taunts).toEqual({ p0: { turns: 2 } });
    expect(view.leechSeed).toEqual({ o0: 'p0' });
    expect(view.perishSong).toEqual({ o0: 3 });
    expect(view.trappers).toEqual({ p0: { side: 'opponent', partyIdx: 0 } });

    const guest = new BattleState(calc);
    applyView(guest, {
      taunts: view.taunts,
      leechSeed: view.leechSeed,
      perishSong: view.perishSong,
      trappers: view.trappers,
    });
    expect(guest.tauntOf(P0)).toBe(2);
    expect(guest.seededBy(O0)).toBe('p0');
    expect(guest.perishOf(O0)).toBe(3);
    expect(guest.isTrapped(P0)).toBe(true);

    // A guest on the opponent side sees the slots (and the trapper's side)
    // mirrored.
    const mirrored = new Perspective('opponent', () => 'Gegner');
    const flip = mirrored.view({
      taunts: view.taunts,
      leechSeed: view.leechSeed,
      perishSong: view.perishSong,
      trappers: view.trappers,
    });
    expect(flip.taunts).toEqual({ o0: { turns: 2 } });
    expect(flip.leechSeed).toEqual({ p0: 'o0' });
    expect(flip.perishSong).toEqual({ p0: 3 });
    expect(flip.trappers).toEqual({ o0: { side: 'player', partyIdx: 0 } });
  });
});
