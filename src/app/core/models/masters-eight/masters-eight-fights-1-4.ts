import type { MasterMember } from './masters-eight.model';

/**
 * Fights 1–4: the quarterfinal losers, in the order they were knocked out of
 * the anime's Masters Eight Tournament (EP1204–EP1207). Their teams are the
 * three quarterfinal Pokémon plus fill-ups from their game teams.
 */

export const ALAIN: MasterMember = {
  trainerId: 'alain',
  name: 'Alain',
  title: 'Sieger der Kalos-Liga',
  rank: 6,
  gen: 6,
  quarterTeam: [0, 1, 2],
  team: [
    {
      speciesNum: 652, speciesId: 'chesnaught', name: 'Brigaron', types: ['Grass', 'Fighting'],
      moves: ['hammerarm', 'spikyshield', 'gyroball', 'pinmissile'], item: 'fightinggem'
    },
    {
      speciesNum: 6, speciesId: 'charizard', name: 'Glurak', types: ['Fire', 'Flying'],
      moves: ['dragonclaw', 'flareblitz', 'blastburn', 'dragonpulse'], item: 'charcoal'
    },
    {
      speciesNum: 687, speciesId: 'malamar', name: 'Calamanero', types: ['Dark', 'Psychic'],
      moves: ['psychocut', 'nightslash', 'superpower', 'foulplay'], item: 'blackglasses'
    },
    {
      speciesNum: 376, speciesId: 'metagross', name: 'Metagross', types: ['Steel', 'Psychic'],
      moves: ['meteormash', 'zenheadbutt', 'bulletpunch', 'hammerarm'], item: 'metalcoat'
    },
    {
      speciesNum: 248, speciesId: 'tyranitar', name: 'Despotar', types: ['Rock', 'Dark'],
      moves: ['stoneedge', 'crunch', 'earthquake', 'hyperbeam'], item: 'hardstone'
    },
    {
      speciesNum: 461, speciesId: 'weavile', name: 'Snibunna', types: ['Dark', 'Ice'],
      moves: ['icepunch', 'nightslash', 'metalclaw', 'iceshard'], item: 'nevermeltice'
    }
  ]
};

export const LANCE: MasterMember = {
  trainerId: 'lance-masters',
  name: 'Siegfried',
  title: 'Champion von Kanto und Johto',
  rank: 4,
  gen: 2,
  quarterTeam: [0, 1, 2],
  team: [
    {
      speciesNum: 149, speciesId: 'dragonite', name: 'Dragoran', types: ['Dragon', 'Flying'],
      moves: ['hyperbeam', 'hurricane', 'icebeam', 'dragonclaw'], item: 'dragonfang'
    },
    {
      speciesNum: 130, speciesId: 'gyarados', name: 'Garados', types: ['Water', 'Flying'],
      moves: ['aquatail', 'dragonpulse', 'icefang', 'dragondance'], item: 'mysticwater'
    },
    {
      speciesNum: 635, speciesId: 'hydreigon', name: 'Trikephalo', types: ['Dark', 'Dragon'],
      moves: ['darkpulse', 'triattack', 'flashcannon', 'dragonpulse'], item: 'blackglasses'
    },
    {
      speciesNum: 142, speciesId: 'aerodactyl', name: 'Aerodactyl', types: ['Rock', 'Flying'],
      moves: ['rockslide', 'wingattack', 'crunch', 'ancientpower'], item: 'sharpbeak'
    },
    {
      speciesNum: 6, speciesId: 'charizard', name: 'Glurak', types: ['Fire', 'Flying'],
      moves: ['flamethrower', 'airslash', 'dragonclaw', 'earthquake'], item: 'charcoal'
    },
    {
      speciesNum: 230, speciesId: 'kingdra', name: 'Seedraking', types: ['Water', 'Dragon'],
      moves: ['hydropump', 'dragonpulse', 'icebeam', 'raindance'], item: 'dragonfang'
    }
  ]
};

export const IRIS: MasterMember = {
  trainerId: 'iris-masters',
  name: 'Lilia',
  title: 'Champion von Einall',
  rank: 7,
  gen: 5,
  quarterTeam: [0, 1, 2],
  team: [
    {
      speciesNum: 530, speciesId: 'excadrill', name: 'Stalobor', types: ['Ground', 'Steel'],
      moves: ['ironhead', 'focusblast', 'drillrun', 'earthquake'], item: 'softsand'
    },
    {
      speciesNum: 149, speciesId: 'dragonite', name: 'Dragoran', types: ['Dragon', 'Flying'],
      moves: ['thunderpunch', 'dragonclaw', 'extremespeed', 'hurricane'], item: 'dragonfang'
    },
    {
      speciesNum: 612, speciesId: 'haxorus', name: 'Maxax', types: ['Dragon'],
      moves: ['outrage', 'dragonclaw', 'gigaimpact', 'dragondance'], item: 'dragonfang'
    },
    {
      speciesNum: 621, speciesId: 'druddigon', name: 'Shardrago', types: ['Dragon'],
      moves: ['dragonclaw', 'firepunch', 'rockslide', 'revenge'], item: 'chartiberry'
    },
    {
      speciesNum: 567, speciesId: 'archeops', name: 'Aeropteryx', types: ['Rock', 'Flying'],
      moves: ['acrobatics', 'rockslide', 'dragonclaw', 'crunch'], item: 'flyinggem'
    },
    {
      speciesNum: 131, speciesId: 'lapras', name: 'Lapras', types: ['Water', 'Ice'],
      moves: ['surf', 'icebeam', 'thunderbolt', 'sing'], item: 'mysticwater'
    }
  ]
};

export const STEVEN: MasterMember = {
  trainerId: 'steven-masters',
  name: 'Troy',
  title: 'Ex-Champion von Hoenn',
  rank: 3,
  gen: 3,
  quarterTeam: [0, 1, 2],
  team: [
    {
      speciesNum: 376, speciesId: 'metagross', name: 'Metagross', types: ['Steel', 'Psychic'],
      moves: ['meteormash', 'psychic', 'flashcannon', 'agility'], item: 'metalcoat'
    },
    {
      speciesNum: 306, speciesId: 'aggron', name: 'Stolloss', types: ['Steel', 'Rock'],
      moves: ['heavyslam', 'rocktomb', 'earthquake', 'ironhead'], item: 'hardstone'
    },
    {
      speciesNum: 346, speciesId: 'cradily', name: 'Wielie', types: ['Rock', 'Grass'],
      moves: ['powerwhip', 'ingrain', 'ancientpower', 'rockslide'], item: 'grassgem'
    },
    {
      speciesNum: 227, speciesId: 'skarmory', name: 'Panzaeron', types: ['Steel', 'Flying'],
      moves: ['steelwing', 'spikes', 'drillpeck', 'toxic'], item: 'metalcoat'
    },
    {
      speciesNum: 348, speciesId: 'armaldo', name: 'Armaldo', types: ['Rock', 'Bug'],
      moves: ['xscissor', 'stoneedge', 'aquatail', 'swordsdance'], item: 'hardstone'
    },
    {
      speciesNum: 344, speciesId: 'claydol', name: 'Lepumentas', types: ['Ground', 'Psychic'],
      moves: ['earthquake', 'psychic', 'reflect', 'lightscreen'], item: 'twistedspoon'
    }
  ]
};
