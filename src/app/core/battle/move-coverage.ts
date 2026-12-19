import { MOVE_DEX } from './move-dex';

/**
 * Which moves with a special effect the battle engine implements (Gen 8
 * rules, `docs/exotic-moves.md`). A move "has a special effect" when its
 * @pkmn/sim data carries anything beyond what the generic resolver reads
 * (damage, secondaries, stat stages, status, heal / drain / recoil,
 * multi-hit, charge / recharge, weather, terrain, crash damage). Every such
 * move of the move library must be listed exactly once: in
 * {@link MODELLED_MOVES} when the engine plays its effect, in
 * {@link UNMODELLED_MOVES} with a reason when it does not (the move then
 * deals its damage or reports "no effect"). `move-coverage.spec.ts` fails on
 * any move missing from both, so a new gap can't slip in unnoticed.
 */

/** Dex fields the generic resolver does not read; any of them marks a special effect. */
const SPECIAL_KEYS = [
  'volatileStatus', 'sideCondition', 'slotCondition', 'pseudoWeather', 'selfSwitch', 'forceSwitch',
  'onHit', 'onTry', 'onTryHit', 'onTryMove', 'onModifyMove', 'onModifyType', 'onModifyPriority',
  'basePowerCallback', 'damageCallback', 'beforeMoveCallback', 'beforeTurnCallback',
  'priorityChargeCallback', 'onBasePower', 'condition', 'ohko', 'damage', 'breaksProtect',
  'ignoreDefensive', 'overrideOffensivePokemon', 'overrideOffensiveStat', 'overrideDefensiveStat',
  'stealsBoosts', 'onAfterHit', 'onDamage', 'onAfterMove', 'onAfterMoveSecondarySelf',
  'onAfterSubDamage', 'multiaccuracy', 'sleepUsable', 'thawsTarget', 'onPrepareHit',
  'onEffectiveness', 'tracksTarget', 'smartTarget', 'onUseMoveMessage', 'onMoveFail', 'onHitField',
  'onHitSide', 'isFutureMove', 'struggleRecoil', 'mindBlownRecoil',
] as const;

/** Volatiles the generic resolver handles itself (secondary confusion and flinch). */
const GENERIC_VOLATILES = new Set(['confusion', 'flinch']);

interface MoveData {
  [key: string]: unknown;
  self?: Record<string, unknown>;
  secondaries?: Record<string, unknown>[] | null;
  flags: Record<string, unknown>;
}

/** Whether the dex data of `moveId` carries an effect beyond the generic resolver. */
export function hasSpecialEffect(moveId: string): boolean {
  const m = MOVE_DEX.moves.get(moveId) as unknown as MoveData & { exists: boolean };
  if (!m?.exists) return false;
  for (const key of SPECIAL_KEYS) {
    const v = m[key];
    if (v === undefined || v === null || v === false) continue;
    if (key === 'volatileStatus' && GENERIC_VOLATILES.has(v as string)) continue;
    return true;
  }
  const self = m.self;
  if (self && (self['volatileStatus'] || self['sideCondition'] || self['onHit'] || self['pseudoWeather'])) return true;
  for (const sec of m.secondaries ?? []) {
    if (sec['volatileStatus'] && !GENERIC_VOLATILES.has(sec['volatileStatus'] as string)) return true;
    if (sec['onHit']) return true;
    if (sec['self'] && !(sec['self'] as Record<string, unknown>)['boosts']) return true;
  }
  return !!m.flags['charge'];
}

/** Why a move's special effect is left out. */
export type UnmodelledReason =
  /** It works on abilities (copy, swap, suppress) - not built yet (`docs/abilities.md`). */
  | 'ability'
  /** A doubles-only interplay (turn order tricks, ally combos, ally-side guards). */
  | 'doubles'
  /** Not built yet, worth building next (`docs/exotic-moves.md`, "Next"). */
  | 'planned'
  /** Rarely relevant (accuracy locks, type tricks, forme changes, joke moves). */
  | 'minor';

/** Moves with a special effect the engine plays. */
export const MODELLED_MOVES: ReadonlySet<string> = new Set([
  'acrobatics', 'acupressure', 'aquaring', 'aromatherapy', 'assurance', 'attract', 'autotomize',
  'avalanche', 'batonpass', 'beatup', 'belch', 'bellydrum', 'bestow', 'bide', 'bind', 'blastburn',
  'blizzard', 'block', 'bounce', 'brickbreak', 'brine', 'bugbite', 'charge', 'chipaway',
  'circlethrow', 'clamp', 'clearsmog', 'copycat', 'counter', 'covet', 'crushgrip', 'curse',
  'defensecurl', 'defog', 'destinybond', 'detect', 'dig', 'disable', 'dive', 'doomdesire',
  'dragonrage', 'dragontail', 'echoedvoice', 'electricterrain', 'electroball', 'embargo', 'encore',
  'endeavor', 'endure', 'eruption', 'facade', 'fakeout', 'falseswipe', 'feint', 'fellstinger',
  'finalgambit', 'firespin', 'fissure', 'flail', 'fling', 'fly', 'flyingpress', 'focusenergy',
  'focuspunch', 'followme', 'forestscurse', 'foulplay', 'freezedry', 'freezeshock', 'frenzyplant',
  'frustration', 'furycutter', 'fusionbolt', 'fusionflare', 'futuresight', 'gigaimpact',
  'grassknot', 'grassyterrain', 'gravity', 'growth', 'guardsplit', 'guardswap', 'guillotine',
  'gyroball', 'haze', 'healbell', 'healblock', 'healingwish', 'heartswap', 'heatcrash',
  'heavyslam', 'helpinghand', 'hex', 'hiddenpower', 'highjumpkick', 'holdback', 'horndrill',
  'hurricane', 'hydrocannon', 'hyperbeam', 'hyperspacefury', 'hyperspacehole', 'iceball',
  'iceburn', 'incinerate', 'infestation', 'ingrain', 'judgment', 'jumpkick', 'kingsshield',
  'knockoff', 'lastresort', 'leechseed', 'lightscreen', 'lowkick', 'luckychant', 'lunardance',
  'magiccoat', 'magicroom', 'magmastorm', 'magnetrise', 'magnitude', 'meanlook', 'mefirst',
  'metalburst', 'metronome', 'mimic', 'minimize', 'mirrorcoat', 'mirrormove', 'mist',
  'mistyterrain', 'moonlight', 'morningsun', 'naturalgift', 'nightmare', 'nightshade', 'outrage',
  'painsplit', 'partingshot', 'payback', 'perishsong', 'petaldance', 'phantomforce', 'pluck',
  'powersplit', 'powerswap', 'powertrick', 'present', 'protect', 'psychup', 'psyshock',
  'psystrike', 'psywave', 'punishment', 'pursuit', 'quickguard', 'rage', 'ragepowder', 'rapidspin',
  'razorwind', 'recycle', 'reflect', 'reflecttype', 'refresh', 'rest', 'retaliate', 'return',
  'revenge', 'reversal', 'roar', 'roaroftime', 'rockwrecker', 'rollout', 'roost', 'sacredsword',
  'safeguard', 'sandtomb', 'scald', 'secretsword', 'seismictoss', 'shadowforce', 'sheercold',
  'skullbash', 'skyattack', 'skydrop', 'sleeptalk', 'smackdown', 'smellingsalts', 'snore', 'soak',
  'solarbeam', 'sonicboom', 'spikes', 'spikyshield', 'spite', 'spitup', 'stealthrock',
  'steameruption', 'stickyweb', 'stockpile', 'storedpower', 'struggle', 'substitute',
  'suckerpunch', 'superfang', 'swallow', 'switcheroo', 'synthesis', 'tailwind', 'taunt',
  'technoblast', 'telekinesis', 'teleport', 'thief', 'thousandarrows', 'thrash', 'thunder',
  'topsyturvy', 'torment', 'toxicspikes', 'transform', 'triattack', 'trick', 'trickortreat',
  'trickroom', 'triplekick', 'trumpcard', 'uproar', 'uturn', 'venoshock', 'voltswitch',
  'wakeupslap', 'watershuriken', 'waterspout', 'weatherball', 'whirlpool', 'whirlwind',
  'wideguard', 'wish', 'wonderroom', 'wrap', 'wringout', 'yawn',
]);

/** Moves whose special effect the engine leaves out, with the reason. */
export const UNMODELLED_MOVES: Readonly<Record<string, UnmodelledReason>> = {
  // ability
  entrainment: 'ability', gastroacid: 'ability', roleplay: 'ability', simplebeam: 'ability',
  skillswap: 'ability', worryseed: 'ability',
  // doubles
  afteryou: 'doubles', allyswitch: 'doubles', craftyshield: 'doubles', firepledge: 'doubles',
  flameburst: 'doubles', flowershield: 'doubles', grasspledge: 'doubles', healpulse: 'doubles',
  magneticflux: 'doubles', matblock: 'doubles', quash: 'doubles', rototiller: 'doubles',
  round: 'doubles', snatch: 'doubles', waterpledge: 'doubles',
  // minor
  assist: 'minor', camouflage: 'minor', celebrate: 'minor', conversion: 'minor',
  conversion2: 'minor', darkvoid: 'minor', electrify: 'minor', fairylock: 'minor',
  foresight: 'minor', geomancy: 'minor', grudge: 'minor', happyhour: 'minor', imprison: 'minor',
  iondeluge: 'minor', lockon: 'minor', mindreader: 'minor', miracleeye: 'minor', mudsport: 'minor',
  naturepower: 'minor', odorsleuth: 'minor', powder: 'minor', psychoshift: 'minor',
  relicsong: 'minor', secretpower: 'minor', sketch: 'minor', spiderweb: 'minor', splash: 'minor',
  thousandwaves: 'minor', venomdrench: 'minor', watersport: 'minor',
};
