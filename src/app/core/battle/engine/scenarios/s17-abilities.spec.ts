import { DamageCalcService } from '../../../services/damage-calc.service';
import { BattlePokemon, freshBoosts, freshStatus } from '../../../models/pokemon.model';
import { berryCheck } from '../../item-effects';
import { isRemovableItem } from '../../item-disruption';
import { MonSpec, Scenario, ScenarioBuilder, ScriptedCommand, switchTo, useMove } from '../testing';

/**
 * S17 - abilities in battle (`docs/abilities.md`): entry effects, immunities,
 * hit reactions, end-of-turn effects, switch-out effects, priority, trapping
 * and the item abilities, played through the real engine. Expected behaviour
 * follows @pkmn/sim Gen 8 (its ability handlers) and Bulbapedia; the damage
 * side of the abilities is compared roll by roll against the sim in
 * `abilities/ability-damage.reference.spec.ts`. Seeded battles; a scripted
 * forfeit ends each one after the turns that matter, and the asserts read
 * state, requests and log keys.
 */

const calc = new DamageCalcService();

/** Scripted turns for one side; `end` forfeits the battle when its turn comes. */
type Turn = ScriptedCommand | 'end';

async function play(
  player: MonSpec[],
  playerTurns: Turn[],
  opponent: MonSpec[],
  opponentTurns: Turn[] = [],
  seed = 'abilities',
): Promise<Scenario> {
  let sc: Scenario | null = null;
  const script = (turns: Turn[]) =>
    turns.map((t): ScriptedCommand =>
      t === 'end'
        ? (req) => {
            sc!.engine.forfeit('player');
            return useMove(req.moves[0].move.showdownId)(req);
          }
        : t,
    );
  sc = new ScenarioBuilder()
    .singles()
    .seed(seed)
    .calc(calc)
    .player({ mons: player, script: script(playerTurns) })
    .opponent({ mons: opponent, script: script(opponentTurns) })
    .build();
  await sc.run();
  return sc;
}

const me = (sc: Scenario) => sc.state.monAt({ side: 'player', pos: 0 })!;
const foe = (sc: Scenario) => sc.state.monAt({ side: 'opponent', pos: 0 })!;
const splash = useMove('splash');

describe('S17 abilities on entry', () => {
  it('Intimidate lowers the foe\'s Attack; Inner Focus ignores it (Gen 8); Rattled speeds up', async () => {
    const plain = await play([{ dexId: 130, moves: ['splash'], ability: 'intimidate' }], ['end'], [{ dexId: 143, moves: ['splash'], ability: 'thickfat' }]);
    expect(foe(plain).boosts.atk).toBe(-1);
    const focus = await play([{ dexId: 130, moves: ['splash'], ability: 'intimidate' }], ['end'], [{ dexId: 149, moves: ['splash'], ability: 'innerfocus' }]);
    expect(foe(focus).boosts.atk).toBe(0);
    expect(focus.logKeys).toContain('battle.log.ability.statGuard');
    const rattled = await play([{ dexId: 130, moves: ['splash'], ability: 'intimidate' }], ['end'], [{ dexId: 129, moves: ['splash'], ability: 'rattled' }]);
    expect(foe(rattled).boosts.atk).toBe(-1);
    expect(foe(rattled).boosts.spe).toBe(1);
  });

  it('Clear Body keeps Intimidate off, Defiant answers it with +2 Attack, Contrary turns it into +1', async () => {
    const intimidator = [{ dexId: 130, moves: ['splash'], ability: 'intimidate' as const }];
    const clear = await play(intimidator, ['end'], [{ dexId: 376, moves: ['splash'], ability: 'clearbody' }]);
    expect(foe(clear).boosts.atk).toBe(0);
    const defiant = await play(intimidator, ['end'], [{ dexId: 625, moves: ['splash'], ability: 'defiant' }]);
    expect(foe(defiant).boosts.atk).toBe(1); // -1, then +2
    const contrary = await play(intimidator, ['end'], [{ dexId: 686, moves: ['splash'], ability: 'contrary' }]);
    expect(foe(contrary).boosts.atk).toBe(1);
  });

  it('Download raises Attack against a lower Defense, Trace copies the foe\'s ability', async () => {
    // Chansey: Defense 5 << Sp. Def 105 → +1 Attack.
    const dl = await play([{ dexId: 137, moves: ['splash'], ability: 'download' }], ['end'], [{ dexId: 113, moves: ['splash'], ability: 'naturalcure' }]);
    expect(me(dl).boosts.atk).toBe(1);
    expect(me(dl).boosts.spa).toBe(0);
    const trace = await play([{ dexId: 282, moves: ['splash'], ability: 'trace' }], ['end'], [{ dexId: 445, moves: ['splash'], ability: 'roughskin' }]);
    expect(trace.logKeys).toContain('battle.log.ability.trace');
    // The traced ability ends with the battle: Porygon leaves it as it came.
    expect(me(trace).ability).toBe('trace');
  });

  it('Frisk reveals the foe\'s item; Pressure announces itself', async () => {
    const frisk = await play([{ dexId: 286, moves: ['splash'], ability: 'frisk' }], ['end'], [{ dexId: 143, moves: ['splash'], item: 'leftovers', ability: 'thickfat' }]);
    expect(foe(frisk).itemRevealed).toBeTrue();
    expect(frisk.logKeys).toContain('battle.log.ability.frisk');
    const pressure = await play([{ dexId: 144, moves: ['splash'], ability: 'pressure' }], ['end'], [{ dexId: 143, moves: ['splash'], ability: 'thickfat' }]);
    expect(pressure.logKeys).toContain('battle.log.ability.pressure');
  });

  it('Air Lock cancels the sandstorm\'s chip damage', async () => {
    const sc = await play(
      [{ dexId: 384, moves: ['splash'], ability: 'airlock' }],
      [splash, 'end'],
      [{ dexId: 248, moves: ['splash'], ability: 'sandstream' }],
    );
    expect(sc.logKeys).not.toContain('battle.log.weather.sandChip');
    expect(me(sc).currentHp).toBe(me(sc).maxHp);
  });
});

describe('S17 abilities around a hit', () => {
  it('Levitate dodges Earthquake, Lightning Rod soaks Thunderbolt for +1 Sp. Atk, Volt Absorb heals', async () => {
    const lev = await play([{ dexId: 94, moves: ['splash'], ability: 'levitate' }], [splash, 'end'], [{ dexId: 445, moves: ['earthquake'] }], [useMove('earthquake')]);
    expect(me(lev).currentHp).toBe(me(lev).maxHp);
    expect(lev.logKeys).toContain('battle.log.ability.immune');
    const rod = await play([{ dexId: 26, moves: ['splash'], ability: 'lightningrod' }], [splash, 'end'], [{ dexId: 135, moves: ['thunderbolt'] }], [useMove('thunderbolt')]);
    expect(me(rod).boosts.spa).toBe(1);
    expect(me(rod).currentHp).toBe(me(rod).maxHp);
    const volt = await play([{ dexId: 135, moves: ['splash'], ability: 'voltabsorb', currentHp: 100 }], [splash, 'end'], [{ dexId: 135, moves: ['thunderbolt'], ability: 'voltabsorb' }], [useMove('thunderbolt')]);
    expect(me(volt).currentHp).toBeGreaterThan(100);
  });

  it('Sturdy survives a knock-out hit from full HP and blocks one-hit KO moves', async () => {
    const hit = await play([{ dexId: 74, moves: ['splash'], ability: 'sturdy' }], [splash, 'end'], [{ dexId: 9, moves: ['hydropump'], ability: 'torrent' }], [useMove('hydropump')]);
    expect(me(hit).currentHp).toBe(1);
    expect(hit.logKeys).toContain('battle.log.ability.sturdy');
    const ohko = await play([{ dexId: 74, moves: ['splash'], ability: 'sturdy' }], [splash, 'end'], [{ dexId: 51, moves: ['fissure'], ability: 'arenatrap' }], [useMove('fissure')]);
    expect(me(ohko).currentHp).toBe(me(ohko).maxHp);
    expect(ohko.logKeys).toContain('battle.log.ability.prevents');
  });

  it('Rough Skin hurts a contact attacker by ⅛ of its max HP; Moxie raises Attack on a knock-out', async () => {
    const rough = await play([{ dexId: 143, moves: ['tackle'], ability: 'thickfat' }], [useMove('tackle'), 'end'], [{ dexId: 445, moves: ['splash'], ability: 'roughskin' }]);
    expect(me(rough).currentHp).toBe(me(rough).maxHp - Math.floor(me(rough).maxHp / 8));
    const moxie = await play(
      [{ dexId: 373, moves: ['dragonclaw'], ability: 'moxie' }],
      [useMove('dragonclaw'), 'end'],
      [{ dexId: 129, moves: ['splash'], currentHp: 1, ability: 'swiftswim' }, { dexId: 129, moves: ['splash'], ability: 'swiftswim' }],
    );
    expect(me(moxie).boosts.atk).toBe(1);
  });

  it('Static paralyses a contact attacker 30 % of the time', async () => {
    let paralysed = 0;
    for (let i = 0; i < 20; i++) {
      const sc = await play([{ dexId: 143, moves: ['tackle'], ability: 'thickfat' }], [useMove('tackle'), 'end'], [{ dexId: 25, moves: ['splash'], ability: 'static' }], [], `static-${i}`);
      if (me(sc).status.major === 'par') paralysed++;
    }
    expect(paralysed).toBeGreaterThan(0);
    expect(paralysed).toBeLessThan(20);
  });

  it('Soundproof blocks Hyper Voice; Wonder Guard only lets super-effective hits through', async () => {
    const sound = await play([{ dexId: 122, moves: ['splash'], ability: 'soundproof' }], [splash, 'end'], [{ dexId: 143, moves: ['hypervoice'], ability: 'thickfat' }], [useMove('hypervoice')]);
    expect(me(sound).currentHp).toBe(me(sound).maxHp);
    const guard = await play([{ dexId: 292, moves: ['splash'], ability: 'wonderguard' }], [splash, 'end'], [{ dexId: 143, moves: ['earthquake'], ability: 'thickfat' }], [useMove('earthquake')]);
    expect(me(guard).currentHp).toBe(me(guard).maxHp);
  });

  it('Synchronize passes a Toxic back; Limber keeps Thunder Wave off', async () => {
    const sync = await play([{ dexId: 151, moves: ['splash'], ability: 'synchronize' }], [splash, 'end'], [{ dexId: 143, moves: ['toxic'], ability: 'thickfat' }], [useMove('toxic')]);
    expect(me(sync).status.major).toBe('tox');
    expect(foe(sync).status.major).toBe('tox');
    const limber = await play([{ dexId: 106, moves: ['splash'], ability: 'limber' }], [splash, 'end'], [{ dexId: 25, moves: ['thunderwave'], ability: 'static' }], [useMove('thunderwave')]);
    expect(me(limber).status.major).toBeNull();
  });

  it('Magic Bounce reflects a status move; Damp stops Explosion', async () => {
    const bounce = await play([{ dexId: 196, moves: ['splash'], ability: 'magicbounce' }], [splash, 'end'], [{ dexId: 143, moves: ['toxic'], ability: 'thickfat' }], [useMove('toxic')]);
    expect(me(bounce).status.major).toBeNull();
    expect(foe(bounce).status.major).toBe('tox');
    const damp = await play([{ dexId: 55, moves: ['splash'], ability: 'damp' }], [splash, 'end'], [{ dexId: 76, moves: ['explosion'], ability: 'sturdy' }], [useMove('explosion')]);
    expect(foe(damp).currentHp).toBe(foe(damp).maxHp);
    expect(me(damp).currentHp).toBe(me(damp).maxHp);
  });

  it('Skill Link hits five times; Contrary turns Leaf Storm\'s drop into a raise', async () => {
    const link = await play([{ dexId: 91, moves: ['iciclespear'], ability: 'skilllink' }], [useMove('iciclespear'), 'end'], [{ dexId: 143, moves: ['splash'], ability: 'thickfat' }]);
    expect(link.logKeys.filter((k) => k === 'battle.log.hit').length).toBe(5);
    const contrary = await play([{ dexId: 497, moves: ['leafstorm'], ability: 'contrary' }], [useMove('leafstorm'), 'end'], [{ dexId: 143, moves: ['splash'], ability: 'thickfat' }]);
    expect(me(contrary).boosts.spa).toBe(2);
  });
});

describe('S17 abilities around the turn', () => {
  it('Prankster moves a status move first; it fails on a Dark type (Gen 7+)', async () => {
    const fast = await play(
      [{ dexId: 302, moves: ['thunderwave'], ability: 'prankster' }],
      [useMove('thunderwave'), 'end'],
      [{ dexId: 169, moves: ['agility'], ability: 'innerfocus' }], // Crobat: much faster than Sableye
      [useMove('agility')],
    );
    expect(fast.logKeys).toContain('battle.log.status.inflict.par');
    const firstUse = fast.logKeys.indexOf('battle.log.usesMove');
    expect(fast.logKeys.slice(firstUse + 1, firstUse + 3)).toContain('battle.log.status.inflict.par');
    const dark = await play([{ dexId: 302, moves: ['thunderwave'], ability: 'prankster' }], [useMove('thunderwave'), 'end'], [{ dexId: 197, moves: ['splash'], ability: 'synchronize' }]);
    expect(foe(dark).status.major).toBeNull();
  });

  it('Speed Boost raises Speed every turn; Truant loafs every other turn', async () => {
    const boost = await play([{ dexId: 291, moves: ['splash'], ability: 'speedboost' }], [splash, splash, 'end'], [{ dexId: 143, moves: ['splash'], ability: 'thickfat' }]);
    expect(me(boost).boosts.spe).toBe(2);
    const truant = await play([{ dexId: 289, moves: ['bulkup'], ability: 'truant' }], [useMove('bulkup'), useMove('bulkup'), useMove('bulkup'), 'end'], [{ dexId: 143, moves: ['splash'], ability: 'thickfat' }]);
    expect(me(truant).boosts.atk).toBe(2); // turns 1 and 3, loafing on turn 2
    expect(truant.logKeys).toContain('battle.log.ability.truant');
  });

  it('Magic Guard takes no burn damage; Poison Heal heals instead of hurting', async () => {
    const guard = await play([{ dexId: 36, moves: ['splash'], ability: 'magicguard', status: { major: 'brn' } }], [splash, 'end'], [{ dexId: 143, moves: ['splash'], ability: 'thickfat' }]);
    expect(me(guard).currentHp).toBe(me(guard).maxHp);
    const heal = await play([{ dexId: 286, moves: ['splash'], ability: 'poisonheal', status: { major: 'tox' }, currentHp: 100 }], [splash, 'end'], [{ dexId: 143, moves: ['splash'], ability: 'thickfat' }]);
    expect(me(heal).currentHp).toBe(100 + Math.floor(me(heal).maxHp / 8));
  });

  it('Regenerator heals ⅓ and Natural Cure cures the status on a switch-out', async () => {
    const sc = await play(
      [
        { dexId: 80, moves: ['splash'], ability: 'regenerator', currentHp: 100 },
        { dexId: 113, moves: ['splash'], ability: 'naturalcure', status: { major: 'par' } },
        { dexId: 143, moves: ['splash'], ability: 'thickfat' },
      ],
      [switchTo(1), switchTo(2), 'end'],
      [{ dexId: 143, moves: ['splash'], ability: 'thickfat' }],
    );
    const team = sc.state.teamOf('player');
    expect(team[0].currentHp).toBe(100 + Math.floor(team[0].maxHp / 3));
    expect(team[1].status.major).toBeNull();
  });

  it('Shadow Tag keeps the foe from switching; Arena Trap lets a Flying type go', async () => {
    const tag = await play(
      [{ dexId: 202, moves: ['splash'], ability: 'shadowtag' }],
      ['end'],
      [{ dexId: 143, moves: ['splash'], ability: 'thickfat' }, { dexId: 143, moves: ['splash'], ability: 'thickfat' }],
    );
    expect(tag.sides.opponent.requests[0][0].switches).toEqual([]);
    const arena = await play(
      [{ dexId: 51, moves: ['splash'], ability: 'arenatrap' }],
      ['end'],
      [{ dexId: 6, moves: ['splash'], ability: 'blaze' }, { dexId: 143, moves: ['splash'], ability: 'thickfat' }],
    );
    expect(arena.sides.opponent.requests[0][0].switches).toEqual([1]);
  });

  it('Unburden doubles Speed once the item it came in with is gone', () => {
    const sceptile: BattlePokemon = { dexId: 254, name: 'Gewaldro', maxHp: 300, currentHp: 300, types: ['grass'], status: freshStatus(), boosts: freshBoosts(), ability: 'unburden' };
    const holding = calc.effectiveSpeed({ ...sceptile, item: 'sitrusberry', abilityState: { heldOnEntry: true } });
    const eaten = calc.effectiveSpeed({ ...sceptile, item: null, abilityState: { heldOnEntry: true } });
    const never = calc.effectiveSpeed({ ...sceptile, item: null, abilityState: { heldOnEntry: false } });
    expect(eaten).toBe(2 * holding);
    expect(never).toBe(holding);
  });
});

describe('S17 item and weight abilities (pure)', () => {
  const base = (patch: Partial<BattlePokemon>): BattlePokemon => ({
    dexId: 143, name: 'Relaxo', maxHp: 400, currentHp: 400, types: ['normal'], status: freshStatus(), boosts: freshBoosts(), ...patch,
  });

  it('Gluttony eats a ¼-HP pinch berry at ½ HP already', () => {
    expect(berryCheck(base({ item: 'liechiberry', currentHp: 200, ability: 'thickfat' }))).toBeNull();
    expect(berryCheck(base({ item: 'liechiberry', currentHp: 200, ability: 'gluttony' }))).not.toBeNull();
  });

  it('Sticky Hold keeps the item from being taken', () => {
    const holder = base({ item: 'leftovers', ability: 'stickyhold' });
    expect(isRemovableItem(holder, base({}), 'knockoff')).toBeFalse();
    expect(isRemovableItem(base({ item: 'leftovers', ability: 'thickfat' }), base({}), 'knockoff')).toBeTrue();
  });

  it('Heavy Metal doubles the weight, Light Metal halves it', () => {
    const plain = calc.weightKg(base({}));
    expect(calc.weightKg(base({ ability: 'heavymetal' }))).toBe(plain * 2);
    expect(calc.weightKg(base({ ability: 'lightmetal' }))).toBe(Math.floor(plain * 5) / 10);
  });
});
