import type { AbilityId } from '../../models/ability.model';

/**
 * Which abilities of the app's species pool (every Gen 1-6 species, base
 * formes, slots 1 / 2 / hidden) the battle engine plays (Gen 8 rules,
 * `docs/abilities.md`). Every reachable ability is listed exactly once: in
 * {@link MODELLED_ABILITIES} when its effect is implemented, in
 * {@link UNMODELLED_ABILITIES} with a reason when it is left out (it is then
 * inert - its name still shows). `ability-coverage.spec.ts` fails on any
 * ability missing from both, so a new gap can't slip in unnoticed.
 */

/** Why an ability's effect is left out. */
export type UnmodelledAbilityReason =
  /** It has no effect in a trainer battle at all (wild encounters, the overworld). */
  | 'noBattleEffect'
  /** It depends on gender, which the app does not model. */
  | 'gender'
  /** It changes the holder's forme (stats, sprite) - formes are not modelled. */
  | 'forme'
  /** It disguises the holder as another party member. */
  | 'disguise'
  /** A doubles-only item hand-over. */
  | 'doubles'
  /** Rarely relevant. */
  | 'minor';

/** Every ability the engine gives an effect; any other ability is inert in battle. */
export const MODELLED_ABILITIES: ReadonlySet<AbilityId> = new Set<AbilityId>([
  // switch-in
  'drizzle', 'drought', 'sandstream', 'snowwarning', 'intimidate', 'download', 'trace', 'frisk',
  'anticipation', 'forewarn', 'pressure', 'unnerve', 'moldbreaker', 'teravolt', 'turboblaze',
  'airlock', 'cloudnine', 'imposter', 'slowstart', 'fairyaura', 'darkaura', 'aurabreak',
  // offense
  'blaze', 'overgrow', 'torrent', 'swarm', 'hugepower', 'purepower', 'guts', 'technician',
  'ironfist', 'strongjaw', 'megalauncher', 'toughclaws', 'tintedlens', 'adaptability', 'sheerforce',
  'reckless', 'sandforce', 'analytic', 'solarpower', 'hustle', 'flareboost', 'toxicboost',
  'defeatist', 'pixilate', 'refrigerate', 'normalize', 'sniper', 'skilllink', 'serenegrace',
  'stench', 'scrappy', 'noguard', 'compoundeyes', 'victorystar', 'superluck', 'unaware', 'plus',
  'minus', 'protean', 'flowergift',
  // defense / immunities
  'levitate', 'flashfire', 'voltabsorb', 'waterabsorb', 'stormdrain', 'lightningrod', 'motordrive',
  'sapsipper', 'thickfat', 'filter', 'solidrock', 'multiscale', 'marvelscale', 'furcoat',
  'heatproof', 'dryskin', 'wonderguard', 'grasspelt', 'friendguard', 'battlearmor', 'shellarmor',
  'sturdy', 'sandveil', 'snowcloak', 'tangledfeet', 'wonderskin', 'soundproof', 'bulletproof',
  'overcoat', 'damp', 'magicbounce', 'telepathy', 'shielddust', 'innerfocus', 'infiltrator',
  // status immunities
  'insomnia', 'vitalspirit', 'sweetveil', 'limber', 'immunity', 'waterveil', 'magmaarmor',
  'owntempo', 'oblivious', 'leafguard', 'aromaveil', 'flowerveil', 'earlybird',
  // stat stages
  'clearbody', 'whitesmoke', 'hypercutter', 'bigpecks', 'keeneye', 'contrary', 'simple', 'defiant',
  'competitive', 'moxie', 'justified', 'rattled', 'weakarmor', 'angerpoint', 'steadfast',
  'speedboost', 'moody',
  // contact and hit reactions
  'roughskin', 'ironbarbs', 'static', 'flamebody', 'poisonpoint', 'effectspore', 'poisontouch',
  'gooey', 'mummy', 'aftermath', 'pickpocket', 'cursedbody', 'colorchange', 'liquidooze',
  'magician', 'synchronize',
  // priority and turn order
  'prankster', 'galewings', 'stall', 'truant',
  // speed
  'chlorophyll', 'swiftswim', 'sandrush', 'quickfeet', 'unburden',
  // end of turn
  'raindish', 'icebody', 'shedskin', 'hydration', 'poisonheal', 'harvest', 'baddreams', 'healer',
  // switch-out
  'regenerator', 'naturalcure',
  // items
  'klutz', 'gluttony', 'cheekpouch', 'stickyhold', 'suctioncups',
  // indirect damage, trapping, weight
  'magicguard', 'rockhead', 'shadowtag', 'arenatrap', 'magnetpull', 'heavymetal', 'lightmetal',
]);

/** Abilities whose effect the engine leaves out, with the reason. */
export const UNMODELLED_ABILITIES: Readonly<Record<string, UnmodelledAbilityReason>> = {
  runaway: 'noBattleEffect', honeygather: 'noBattleEffect', illuminate: 'noBattleEffect',
  rivalry: 'gender', cutecharm: 'gender',
  forecast: 'forme', multitype: 'forme', stancechange: 'forme', zenmode: 'forme',
  illusion: 'disguise',
  symbiosis: 'doubles',
  pickup: 'minor',
};
