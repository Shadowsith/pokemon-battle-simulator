export interface TrainerAvatar {
  /** Pokémon Showdown trainer sprite filename, without extension. */
  id: string;
  label: string;
}

/** A curated avatar plus how many Masters variants exist for it. */
interface CuratedAvatar extends TrainerAvatar {
  /** Number of `<base>-masters[N]` sprites in assets/trainers. */
  masters?: number;
  /** Sprite base name for the variants when it differs from `id` ("leaf" for "leaf-gen3"). */
  mastersBase?: string;
}

/**
 * Local asset path for a trainer avatar sprite. The sprites are downloaded
 * from play.pokemonshowdown.com by scripts/fetch-trainers.mjs - keep the id
 * list there in sync with TRAINER_AVATARS below.
 */
export function trainerAvatarPath(id: string): string {
  return `assets/trainers/${id}.png`;
}

/**
 * Local asset path for a trainer's anime artwork, generated from the sprite by
 * scripts/trainer-artwork/generate-trainer-artwork.mjs. Only ids listed in
 * assets/trainers/artwork/index.json have one - see TrainerImageService.
 */
export function trainerArtworkPath(id: string): string {
  return `assets/trainers/artwork/${id}.webp`;
}

const CURATED_AVATARS: CuratedAvatar[] = [
  // Protagonists
  { id: 'red', label: 'Red', masters: 4 },
  { id: 'blue', label: 'Blue', masters: 2 },
  { id: 'green', label: 'Green' },
  { id: 'leaf-gen3', label: 'Leaf', masters: 2, mastersBase: 'leaf' },
  { id: 'ethan', label: 'Ethan', masters: 1 },
  { id: 'lyra', label: 'Lyra', masters: 2 },
  { id: 'kris', label: 'Kris', masters: 2 },
  { id: 'brendan', label: 'Brendan', masters: 3 },
  { id: 'may', label: 'May', masters: 4 },
  { id: 'lucas', label: 'Lucas' },
  { id: 'dawn', label: 'Dawn', masters: 3 },
  { id: 'hilbert', label: 'Hilbert', masters: 3 },
  { id: 'hilda', label: 'Hilda', masters: 4 },
  { id: 'nate', label: 'Nate', masters: 1 },
  { id: 'rosa', label: 'Rosa', masters: 4 },
  { id: 'calem', label: 'Calem', masters: 1 },
  { id: 'serena', label: 'Serena', masters: 3 },
  { id: 'elio', label: 'Elio', masters: 1 },
  { id: 'selene', label: 'Selene', masters: 2 },
  { id: 'victor', label: 'Victor', masters: 1 },
  { id: 'gloria', label: 'Gloria', masters: 2 },
  { id: 'florian-s', label: 'Florian', masters: 1, mastersBase: 'florian' },
  { id: 'juliana-s', label: 'Juliana', masters: 1, mastersBase: 'juliana' },
  { id: 'rei', label: 'Rei', masters: 1 },
  // Rivals & story characters
  { id: 'silver', label: 'Silver', masters: 2 },
  { id: 'wally', label: 'Wally', masters: 1 },
  { id: 'barry', label: 'Barry', masters: 1 },
  { id: 'cheren', label: 'Cheren', masters: 1 },
  { id: 'bianca', label: 'Bianca', masters: 1 },
  { id: 'hugh', label: 'Hugh', masters: 1 },
  { id: 'n', label: 'N', masters: 3 },
  { id: 'hau', label: 'Hau', masters: 1 },
  { id: 'gladion', label: 'Gladion', masters: 2 },
  { id: 'lillie', label: 'Lillie', masters: 5 },
  { id: 'hop', label: 'Hop', masters: 1 },
  { id: 'marnie', label: 'Marnie', masters: 4 },
  { id: 'bede', label: 'Bede', masters: 2 },
  { id: 'nemona-s', label: 'Nemona', masters: 1, mastersBase: 'nemona' },
  { id: 'adaman', label: 'Adaman', masters: 2 },
  { id: 'irida', label: 'Irida', masters: 2 },
  { id: 'shauna', label: 'Shauna', masters: 1 },
  { id: 'lisia', label: 'Lisia', masters: 1 },
  { id: 'zinnia', label: 'Zinnia', masters: 1 },
  { id: 'sonia', label: 'Sonia', masters: 2 },
  { id: 'arven-s', label: 'Arven', masters: 1, mastersBase: 'arven' },
  { id: 'kieran', label: 'Kieran', masters: 1 },
  { id: 'carmine', label: 'Carmine', masters: 1 },
  { id: 'perrin', label: 'Perrin', masters: 1 },
  { id: 'marley', label: 'Marley', masters: 1 },
  { id: 'ingo', label: 'Ingo', masters: 1 },
  { id: 'emmet', label: 'Emmet', masters: 1 },
  { id: 'sycamore', label: 'Sycamore', masters: 1 },
  // Champions & Gym Leaders
  { id: 'cynthia', label: 'Cynthia', masters: 5 },
  { id: 'lance', label: 'Lance', masters: 2 },
  { id: 'steven', label: 'Steven', masters: 5 },
  { id: 'leon', label: 'Leon', masters: 2 },
  { id: 'giovanni', label: 'Giovanni', masters: 2 },
  { id: 'cyrus', label: 'Cyrus', masters: 1 },
  { id: 'lysandre', label: 'Lysandre', masters: 1 },
  { id: 'guzma', label: 'Guzma', masters: 1 },
  { id: 'lusamine', label: 'Lusamine', masters: 1 },
  { id: 'misty', label: 'Misty', masters: 1 },
  { id: 'brock', label: 'Brock', masters: 1 },
  { id: 'erika', label: 'Erika', masters: 3 },
  { id: 'sabrina', label: 'Sabrina', masters: 1 },
  { id: 'morty', label: 'Morty', masters: 3 },
  { id: 'jasmine', label: 'Jasmine', masters: 3 },
  { id: 'volkner', label: 'Volkner', masters: 1 },
  { id: 'flannery', label: 'Flannery' },
  { id: 'nessa', label: 'Nessa', masters: 1 },
  { id: 'bugsy', label: 'Bugsy', masters: 1 },
  { id: 'whitney', label: 'Whitney', masters: 1 },
  { id: 'clair', label: 'Clair', masters: 1 },
  { id: 'roxanne', label: 'Roxanne', masters: 1 },
  { id: 'wallace', label: 'Wallace', masters: 1 },
  { id: 'liza', label: 'Liza', masters: 1 },
  { id: 'tate', label: 'Tate', masters: 1 },
  { id: 'gardenia', label: 'Gardenia', masters: 1 },
  { id: 'candice', label: 'Candice', masters: 1 },
  { id: 'burgh', label: 'Burgh', masters: 1 },
  { id: 'elesa', label: 'Elesa', masters: 3 },
  { id: 'skyla', label: 'Skyla', masters: 3 },
  { id: 'roxie', label: 'Roxie', masters: 1 },
  { id: 'korrina', label: 'Korrina', masters: 1 },
  { id: 'viola', label: 'Viola', masters: 1 },
  { id: 'kabu', label: 'Kabu', masters: 1 },
  { id: 'raihan', label: 'Raihan', masters: 1 },
  { id: 'piers', label: 'Piers', masters: 1 },
  { id: 'bea', label: 'Bea', masters: 1 },
  { id: 'allister', label: 'Allister', masters: 1 },
  { id: 'larry', label: 'Larry', masters: 2 },
  { id: 'iono', label: 'Iono', masters: 2 },
  // Elite Four & Champions
  { id: 'phoebe-gen6', label: 'Phoebe', masters: 1, mastersBase: 'phoebe' },
  { id: 'grimsley', label: 'Grimsley', masters: 1 },
  { id: 'shauntal', label: 'Shauntal', masters: 1 },
  { id: 'caitlin', label: 'Caitlin', masters: 1 },
  { id: 'siebold', label: 'Siebold', masters: 1 },
  { id: 'iris', label: 'Iris', masters: 2 },
  { id: 'diantha', label: 'Diantha', masters: 2 },
  { id: 'lacey', label: 'Lacey', masters: 1 },
  { id: 'poppy', label: 'Poppy', masters: 1 },
  { id: 'rika', label: 'Rika', masters: 1 },
  // Alola trial captains
  { id: 'acerola', label: 'Acerola', masters: 3 },
  { id: 'lana', label: 'Lana', masters: 2 },
  { id: 'mallow', label: 'Mallow', masters: 1 },
  { id: 'mina', label: 'Mina', masters: 1 }
];

/**
 * Every selectable avatar: each curated trainer followed by its Pokémon
 * Masters EX variants ("leaf-masters", "leaf-masters2", …).
 */
export const TRAINER_AVATARS: TrainerAvatar[] = CURATED_AVATARS.flatMap(
  ({ id, label, masters = 0, mastersBase = id }) => [
    { id, label },
    ...Array.from({ length: masters }, (_, i) => ({
      id: `${mastersBase}-masters${i ? i + 1 : ''}`,
      label: `${label} (Masters${i ? ' ' + (i + 1) : ''})`
    }))
  ]
);

export const DEFAULT_TRAINER_AVATAR = 'red';

export function isTrainerAvatarId(id: string): boolean {
  return TRAINER_AVATARS.some((a) => a.id === id);
}

/**
 * A display name for any Showdown trainer sprite id - the curated label when
 * we have one (without its Masters tag), otherwise a best-effort prettified version of the id
 * ("acetrainerf-gen4" -> "Acetrainerf", "team-rocket-grunt" -> "Team Rocket Grunt").
 */
export function trainerLabel(id: string): string {
  const known = TRAINER_AVATARS.find((a) => a.id === id);
  if (known) return known.label.replace(/ \(Masters.*\)$/, '');

  const base = id.split('-')[0].replace(/([a-z])([A-Z])/g, '$1 $2');
  return base
    .split(/[\s_]+/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}
