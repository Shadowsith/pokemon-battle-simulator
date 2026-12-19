/**
 * The optional fifth fight of a Top-Vier run: the region's champion. Gen 1-5 use
 * the Champion Tournament teams of the PWT in Schwarz 2 / Weiß 2 (PokéWiki,
 * "PWT: Championturnier"; Siegfried's six are his full "Champturnier" set).
 * Kalos has no champion fight in this roster, so the rival (Kalem or Serena, one
 * rolled per run, with a random starter line) from Batika City stands in.
 * Only species, moves and items are kept: levels, abilities and genders are
 * not modelled, and Mega Evolution is not either (Absol stays in base form).
 */

import type { RunMember } from './trainer-run.model';

/** Kanto: rival Blau (Champion of Gen 1). */
export const KANTO_CHAMPIONS: RunMember[] = [
  {
    trainerId: 'blue-gen1champion',
    name: 'Blau',
    title: 'Champion von Kanto',
    team: [
      {
        speciesNum: 142, speciesId: 'aerodactyl', name: 'Aerodactyl', types: ['Rock', 'Flying'],
        moves: ['stoneedge', 'earthquake', 'icefang', 'fireblast'],
        item: 'choiceband'
      },
      {
        speciesNum: 103, speciesId: 'exeggutor', name: 'Kokowei', types: ['Grass', 'Psychic'],
        moves: ['leafstorm', 'woodhammer', 'zenheadbutt', 'leechseed'],
        item: 'lifeorb'
      },
      {
        speciesNum: 130, speciesId: 'gyarados', name: 'Garados', types: ['Water', 'Flying'],
        moves: ['waterfall', 'icefang', 'earthquake', 'outrage']
      },
      {
        speciesNum: 65, speciesId: 'alakazam', name: 'Simsala', types: ['Psychic'],
        moves: ['psychic', 'focusblast', 'shadowball', 'reflect'],
        item: 'focussash'
      },
      {
        speciesNum: 59, speciesId: 'arcanine', name: 'Arkani', types: ['Fire'],
        moves: ['flareblitz', 'wildcharge', 'closecombat', 'extremespeed'],
        item: 'expertbelt'
      },
      {
        speciesNum: 68, speciesId: 'machamp', name: 'Machomei', types: ['Fighting'],
        moves: ['superpower', 'stoneedge', 'firepunch', 'bulletpunch'],
        item: 'whiteherb'
      }
    ]
  }
];

/** Johto: Siegfried. */
export const JOHTO_CHAMPIONS: RunMember[] = [
  {
    trainerId: 'lance-gen2',
    name: 'Siegfried',
    title: 'Champion von Johto',
    team: [
      {
        speciesNum: 149, speciesId: 'dragonite', name: 'Dragoran', types: ['Dragon', 'Flying'],
        moves: ['icepunch', 'firepunch', 'extremespeed', 'dracometeor'],
        item: 'focussash'
      },
      {
        speciesNum: 373, speciesId: 'salamence', name: 'Brutalanda', types: ['Dragon', 'Flying'],
        moves: ['earthquake', 'dragonclaw', 'crunch', 'stoneedge'],
        item: 'expertbelt'
      },
      {
        speciesNum: 230, speciesId: 'kingdra', name: 'Seedraking', types: ['Water', 'Dragon'],
        moves: ['surf', 'icebeam', 'dragonpulse', 'flashcannon'],
        item: 'scopelens'
      },
      {
        speciesNum: 612, speciesId: 'haxorus', name: 'Maxax', types: ['Dragon'],
        moves: ['outrage', 'superpower', 'earthquake', 'rockslide'],
        item: 'choicescarf'
      },
      {
        speciesNum: 635, speciesId: 'hydreigon', name: 'Trikephalo', types: ['Dark', 'Dragon'],
        moves: ['earthpower', 'fireblast', 'dracometeor', 'darkpulse'],
        item: 'whiteherb'
      },
      {
        speciesNum: 330, speciesId: 'flygon', name: 'Libelldra', types: ['Ground', 'Dragon'],
        moves: ['dracometeor', 'earthpower', 'solarbeam', 'uturn'],
        item: 'powerherb'
      }
    ]
  }
];

/** Hoenn: Troy (Steven Stone). */
export const HOENN_CHAMPIONS: RunMember[] = [
  {
    trainerId: 'steven-gen3',
    name: 'Troy',
    title: 'Champion von Hoenn',
    team: [
      {
        speciesNum: 376, speciesId: 'metagross', name: 'Metagross', types: ['Steel', 'Psychic'],
        moves: ['hammerarm', 'bulletpunch', 'zenheadbutt', 'earthquake'],
        item: 'occaberry'
      },
      {
        speciesNum: 306, speciesId: 'aggron', name: 'Stolloss', types: ['Steel', 'Rock'],
        moves: ['headsmash', 'metalburst', 'earthquake', 'avalanche'],
        item: 'airballoon'
      },
      {
        speciesNum: 530, speciesId: 'excadrill', name: 'Stalobor', types: ['Ground', 'Steel'],
        moves: ['earthquake', 'rockslide', 'xscissor', 'sandstorm'],
        item: 'focussash'
      },
      {
        speciesNum: 567, speciesId: 'archeops', name: 'Aeropteryx', types: ['Rock', 'Flying'],
        moves: ['quickattack', 'acrobatics', 'headsmash', 'earthquake'],
        item: 'sitrusberry'
      },
      {
        speciesNum: 346, speciesId: 'cradily', name: 'Wielie', types: ['Rock', 'Grass'],
        moves: ['stoneedge', 'seedbomb', 'earthquake', 'sandstorm'],
        item: 'expertbelt'
      },
      {
        speciesNum: 348, speciesId: 'armaldo', name: 'Armaldo', types: ['Rock', 'Bug'],
        moves: ['xscissor', 'rockblast', 'earthquake', 'superpower'],
        item: 'whiteherb'
      }
    ]
  }
];

/** Sinnoh: Cynthia. */
export const SINNOH_CHAMPIONS: RunMember[] = [
  {
    trainerId: 'cynthia-gen4',
    name: 'Cynthia',
    title: 'Championin von Sinnoh',
    team: [
      {
        speciesNum: 445, speciesId: 'garchomp', name: 'Knakrack', types: ['Dragon', 'Ground'],
        moves: ['swordsdance', 'earthquake', 'outrage', 'stoneedge'],
        item: 'focussash'
      },
      {
        speciesNum: 442, speciesId: 'spiritomb', name: 'Kryppuk', types: ['Ghost', 'Dark'],
        moves: ['willowisp', 'painsplit', 'protect', 'suckerpunch'],
        item: 'rockyhelmet'
      },
      {
        speciesNum: 468, speciesId: 'togekiss', name: 'Togekiss', types: ['Fairy', 'Flying'],
        moves: ['aurasphere', 'shadowball', 'grassknot', 'airslash'],
        item: 'leftovers'
      },
      {
        speciesNum: 448, speciesId: 'lucario', name: 'Lucario', types: ['Fighting', 'Steel'],
        moves: ['closecombat', 'extremespeed', 'stoneedge', 'darkpulse'],
        item: 'lifeorb'
      },
      {
        speciesNum: 407, speciesId: 'roserade', name: 'Roserade', types: ['Grass', 'Poison'],
        moves: ['sleeppowder', 'leafstorm', 'shadowball', 'sludgebomb'],
        item: 'whiteherb'
      },
      {
        speciesNum: 471, speciesId: 'glaceon', name: 'Glaziola', types: ['Ice'],
        moves: ['icebeam', 'signalbeam', 'shadowball', 'waterpulse'],
        item: 'choicescarf'
      }
    ]
  }
];

/** Einall: Lauro. */
export const EINALL_CHAMPIONS: RunMember[] = [
  {
    trainerId: 'alder',
    name: 'Lauro',
    title: 'Champion von Einall',
    team: [
      {
        speciesNum: 637, speciesId: 'volcarona', name: 'Ramoth', types: ['Bug', 'Fire'],
        moves: ['quiverdance', 'heatwave', 'bugbuzz', 'psychic'],
        item: 'chartiberry'
      },
      {
        speciesNum: 534, speciesId: 'conkeldurr', name: 'Meistagrif', types: ['Fighting'],
        moves: ['hammerarm', 'machpunch', 'payback', 'stoneedge'],
        item: 'lifeorb'
      },
      {
        speciesNum: 579, speciesId: 'reuniclus', name: 'Zytomega', types: ['Psychic'],
        moves: ['lightscreen', 'reflect', 'toxic', 'psychic'],
        item: 'leftovers'
      },
      {
        speciesNum: 553, speciesId: 'krookodile', name: 'Rabigator', types: ['Ground', 'Dark'],
        moves: ['earthquake', 'crunch', 'stoneedge', 'outrage'],
        item: 'expertbelt'
      },
      {
        speciesNum: 609, speciesId: 'chandelure', name: 'Skelabra', types: ['Ghost', 'Fire'],
        moves: ['flamethrower', 'shadowball', 'energyball', 'psychic'],
        item: 'choicescarf'
      },
      {
        speciesNum: 628, speciesId: 'braviary', name: 'Washakwil', types: ['Normal', 'Flying'],
        moves: ['bravebird', 'superpower', 'rockslide', 'uturn'],
        item: 'choiceband'
      }
    ]
  }
];

/** Kalos: Kalem or Serena in Batika City; one of the six is rolled per run. */
export const KALOS_CHAMPIONS: RunMember[] = [
  {
    trainerId: 'calem',
    name: 'Kalem',
    title: 'Rivale aus Batika City (Igamaro)',
    team: [
      {
        speciesNum: 678, speciesId: 'meowstic', name: 'Psiaugon', types: ['Psychic'],
        moves: ['psychic', 'fakeout', 'disarmingvoice', 'shadowball']
      },
      {
        speciesNum: 135, speciesId: 'jolteon', name: 'Blitza', types: ['Electric'],
        moves: ['thunder', 'doublekick', 'quickattack']
      },
      {
        speciesNum: 655, speciesId: 'delphox', name: 'Fennexis', types: ['Fire', 'Psychic'],
        moves: ['fireblast', 'psychic', 'shadowball']
      },
      {
        speciesNum: 334, speciesId: 'altaria', name: 'Altaria', types: ['Dragon', 'Flying'],
        moves: ['dragonpulse', 'dazzlinggleam', 'confide']
      },
      {
        speciesNum: 36, speciesId: 'clefable', name: 'Pixi', types: ['Fairy'],
        moves: ['moonblast', 'meteormash', 'focusblast', 'sing']
      },
      {
        speciesNum: 359, speciesId: 'absol', name: 'Absol', types: ['Dark'],
        moves: ['slash', 'swordsdance', 'quickattack', 'nightslash']
      }
    ]
  },
  {
    trainerId: 'calem',
    name: 'Kalem',
    title: 'Rivale aus Batika City (Fynx)',
    team: [
      {
        speciesNum: 678, speciesId: 'meowstic', name: 'Psiaugon', types: ['Psychic'],
        moves: ['psychic', 'fakeout', 'disarmingvoice', 'shadowball']
      },
      {
        speciesNum: 136, speciesId: 'flareon', name: 'Flamara', types: ['Fire'],
        moves: ['fireblast', 'bite', 'quickattack']
      },
      {
        speciesNum: 658, speciesId: 'greninja', name: 'Quajutsu', types: ['Water', 'Dark'],
        moves: ['hydropump', 'darkpulse', 'icebeam']
      },
      {
        speciesNum: 334, speciesId: 'altaria', name: 'Altaria', types: ['Dragon', 'Flying'],
        moves: ['dragonpulse', 'dazzlinggleam', 'confide']
      },
      {
        speciesNum: 36, speciesId: 'clefable', name: 'Pixi', types: ['Fairy'],
        moves: ['moonblast', 'meteormash', 'focusblast', 'sing']
      },
      {
        speciesNum: 359, speciesId: 'absol', name: 'Absol', types: ['Dark'],
        moves: ['slash', 'swordsdance', 'quickattack', 'nightslash']
      }
    ]
  },
  {
    trainerId: 'calem',
    name: 'Kalem',
    title: 'Rivale aus Batika City (Froxy)',
    team: [
      {
        speciesNum: 678, speciesId: 'meowstic', name: 'Psiaugon', types: ['Psychic'],
        moves: ['psychic', 'fakeout', 'disarmingvoice', 'shadowball']
      },
      {
        speciesNum: 134, speciesId: 'vaporeon', name: 'Aquana', types: ['Water'],
        moves: ['hydropump', 'aurorabeam', 'quickattack']
      },
      {
        speciesNum: 652, speciesId: 'chesnaught', name: 'Brigaron', types: ['Grass', 'Fighting'],
        moves: ['woodhammer', 'brickbreak', 'bodyslam']
      },
      {
        speciesNum: 334, speciesId: 'altaria', name: 'Altaria', types: ['Dragon', 'Flying'],
        moves: ['dragonpulse', 'dazzlinggleam', 'confide']
      },
      {
        speciesNum: 36, speciesId: 'clefable', name: 'Pixi', types: ['Fairy'],
        moves: ['moonblast', 'meteormash', 'focusblast', 'sing']
      },
      {
        speciesNum: 359, speciesId: 'absol', name: 'Absol', types: ['Dark'],
        moves: ['slash', 'swordsdance', 'quickattack', 'nightslash']
      }
    ]
  },
  {
    trainerId: 'serena',
    name: 'Serena',
    title: 'Rivalein aus Batika City (Igamaro)',
    team: [
      {
        speciesNum: 678, speciesId: 'meowstic', name: 'Psiaugon', types: ['Psychic'],
        moves: ['psychic', 'fakeout', 'disarmingvoice', 'shadowball']
      },
      {
        speciesNum: 135, speciesId: 'jolteon', name: 'Blitza', types: ['Electric'],
        moves: ['thunder', 'doublekick', 'quickattack']
      },
      {
        speciesNum: 655, speciesId: 'delphox', name: 'Fennexis', types: ['Fire', 'Psychic'],
        moves: ['fireblast', 'psychic', 'shadowball']
      },
      {
        speciesNum: 334, speciesId: 'altaria', name: 'Altaria', types: ['Dragon', 'Flying'],
        moves: ['dragonpulse', 'dazzlinggleam', 'confide']
      },
      {
        speciesNum: 36, speciesId: 'clefable', name: 'Pixi', types: ['Fairy'],
        moves: ['moonblast', 'meteormash', 'focusblast', 'sing']
      },
      {
        speciesNum: 359, speciesId: 'absol', name: 'Absol', types: ['Dark'],
        moves: ['slash', 'swordsdance', 'quickattack', 'nightslash']
      }
    ]
  },
  {
    trainerId: 'serena',
    name: 'Serena',
    title: 'Rivalein aus Batika City (Fynx)',
    team: [
      {
        speciesNum: 678, speciesId: 'meowstic', name: 'Psiaugon', types: ['Psychic'],
        moves: ['psychic', 'fakeout', 'disarmingvoice', 'shadowball']
      },
      {
        speciesNum: 136, speciesId: 'flareon', name: 'Flamara', types: ['Fire'],
        moves: ['fireblast', 'bite', 'quickattack']
      },
      {
        speciesNum: 658, speciesId: 'greninja', name: 'Quajutsu', types: ['Water', 'Dark'],
        moves: ['hydropump', 'darkpulse', 'icebeam']
      },
      {
        speciesNum: 334, speciesId: 'altaria', name: 'Altaria', types: ['Dragon', 'Flying'],
        moves: ['dragonpulse', 'dazzlinggleam', 'confide']
      },
      {
        speciesNum: 36, speciesId: 'clefable', name: 'Pixi', types: ['Fairy'],
        moves: ['moonblast', 'meteormash', 'focusblast', 'sing']
      },
      {
        speciesNum: 359, speciesId: 'absol', name: 'Absol', types: ['Dark'],
        moves: ['slash', 'swordsdance', 'quickattack', 'nightslash']
      }
    ]
  },
  {
    trainerId: 'serena',
    name: 'Serena',
    title: 'Rivalein aus Batika City (Froxy)',
    team: [
      {
        speciesNum: 678, speciesId: 'meowstic', name: 'Psiaugon', types: ['Psychic'],
        moves: ['psychic', 'fakeout', 'disarmingvoice', 'shadowball']
      },
      {
        speciesNum: 134, speciesId: 'vaporeon', name: 'Aquana', types: ['Water'],
        moves: ['hydropump', 'aurorabeam', 'quickattack']
      },
      {
        speciesNum: 652, speciesId: 'chesnaught', name: 'Brigaron', types: ['Grass', 'Fighting'],
        moves: ['woodhammer', 'brickbreak', 'bodyslam']
      },
      {
        speciesNum: 334, speciesId: 'altaria', name: 'Altaria', types: ['Dragon', 'Flying'],
        moves: ['dragonpulse', 'dazzlinggleam', 'confide']
      },
      {
        speciesNum: 36, speciesId: 'clefable', name: 'Pixi', types: ['Fairy'],
        moves: ['moonblast', 'meteormash', 'focusblast', 'sing']
      },
      {
        speciesNum: 359, speciesId: 'absol', name: 'Absol', types: ['Dark'],
        moves: ['slash', 'swordsdance', 'quickattack', 'nightslash']
      }
    ]
  }
];

