// Popularity ranking of the selectable trainer avatars (TRAINER_AVATARS in
// src/app/core/models/trainer.model.ts), most famous first. Used by
// generate-trainer-artwork.mjs to pick the image model per trainer: the
// well-known ones (anime, games and merchandise presence) go to Nano Banana,
// which knows them and draws them closer to their official look; the rest go
// straight to Seedream, which follows the pixel sprite more literally.
//
// Keys are characters, not sprite ids: every sprite of a character (its game
// sprite and its Pokémon Masters EX variants) shares the character's rank.

export const FAME_RANKING = [
  // Anime regulars and franchise faces
  'red', 'misty', 'brock', 'blue', 'giovanni', 'cynthia', 'serena', 'may', 'dawn', 'n', 'lillie',
  'leon', 'marnie', 'lance', 'steven', 'erika', 'sabrina', 'silver', 'hop', 'green', 'leaf',
  'ethan', 'brendan', 'hilda', 'gloria',
  // Well known among players
  'nessa', 'nemona', 'lyra', 'cyrus', 'hilbert', 'rosa', 'bede', 'gladion', 'guzma', 'selene',
  'elio', 'victor', 'calem', 'lucas', 'kris', 'barry', 'cheren', 'bianca',
  // Less known
  'hau', 'jasmine', 'morty', 'wally', 'volkner', 'nate', 'hugh', 'flannery', 'florian', 'juliana',
  'poppy', 'rika', 'rei', 'adaman', 'irida', 'acerola', 'lana', 'mallow', 'mina', 'lysandre',
  'lusamine', 'shauna', 'lisia', 'zinnia', 'sonia', 'arven', 'kieran', 'carmine', 'perrin',
  'marley', 'ingo', 'emmet', 'sycamore', 'phoebe', 'grimsley', 'shauntal', 'caitlin', 'siebold',
  'iris', 'diantha', 'lacey', 'bugsy', 'whitney', 'clair', 'roxanne', 'wallace', 'liza', 'tate',
  'gardenia', 'candice', 'burgh', 'elesa', 'skyla', 'roxie', 'korrina', 'viola', 'kabu', 'raihan',
  'piers', 'bea', 'allister', 'larry', 'iono',
];

/** Characters ranked above this index are generated with Nano Banana, the rest with Seedream. */
export const NANO_BANANA_TOP = 25;

/** Character key of a sprite id: "leaf-masters2" -> "leaf", "leaf-gen3" -> "leaf", "nemona-s" -> "nemona". */
export function characterOf(id) {
  return id.replace(/-masters\d*$/, '').replace(/-(gen\d|s)$/, '');
}

/** 0-based fame rank of a sprite id, Infinity for characters not in the ranking. */
export function fameRank(id) {
  const rank = FAME_RANKING.indexOf(characterOf(id));
  return rank < 0 ? Infinity : rank;
}
