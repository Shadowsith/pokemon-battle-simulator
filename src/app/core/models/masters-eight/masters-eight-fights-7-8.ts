import type { MasterMember } from './masters-eight.model';

/**
 * Fights 7–8: the final. Leon lost the final to Ash (EP1221), whose place Red
 * takes with Ash's team — so Red, the world champion, is the last opponent of
 * the run. Gen 8 team members get Gen 6 stand-ins by role and moves
 * (docs/masters-eight-concept.md, option A); {@link MasterMon.animeNote} names
 * the anime species.
 */

export const LEON: MasterMember = {
  trainerId: 'leon-masters',
  name: 'Delion',
  title: 'Monarch von Galar',
  rank: 1,
  gen: 6,
  quarterTeam: [1, 0, 2],
  team: [
    {
      speciesNum: 6, speciesId: 'charizard', name: 'Glurak', types: ['Fire', 'Flying'],
      moves: ['flamethrower', 'airslash', 'dragonpulse', 'ancientpower'], item: 'charcoal'
    },
    {
      speciesNum: 254, speciesId: 'sceptile', name: 'Gewaldro', types: ['Grass'],
      moves: ['leafblade', 'acrobatics', 'earthquake', 'crunch'], item: 'miracleseed',
      animeNote: 'im Anime: Rillaboom'
    },
    {
      speciesNum: 612, speciesId: 'haxorus', name: 'Maxax', types: ['Dragon'],
      moves: ['dragonclaw', 'dragontail', 'earthquake', 'dragondance'], item: 'dragonfang',
      animeNote: 'im Anime: Dragapult'
    },
    {
      speciesNum: 122, speciesId: 'mrmime', name: 'Pantimos', types: ['Psychic', 'Fairy'],
      moves: ['psychic', 'icepunch', 'icywind', 'reflect'], item: 'twistedspoon',
      animeNote: 'im Anime: Pantifrost'
    },
    {
      speciesNum: 257, speciesId: 'blaziken', name: 'Lohgock', types: ['Fire', 'Fighting'],
      moves: ['flareblitz', 'highjumpkick', 'thunderpunch', 'bravebird'], item: 'firegem',
      animeNote: 'im Anime: Liberlo'
    },
    {
      speciesNum: 658, speciesId: 'greninja', name: 'Quajutsu', types: ['Water', 'Dark'],
      moves: ['hydropump', 'darkpulse', 'icebeam', 'watershuriken'], item: 'mysticwater',
      animeNote: 'im Anime: Intelleon'
    }
  ]
};

export const RED: MasterMember = {
  trainerId: 'red-masters',
  name: 'Rot',
  title: 'Sieger der Alola-Liga',
  rank: 8,
  gen: 1,
  quarterTeam: [5, 1, 0],
  team: [
    {
      speciesNum: 25, speciesId: 'pikachu', name: 'Pikachu', types: ['Electric'],
      moves: ['thunderbolt', 'irontail', 'quickattack', 'electroweb'], item: 'magnet'
    },
    {
      speciesNum: 94, speciesId: 'gengar', name: 'Gengar', types: ['Ghost', 'Poison'],
      moves: ['shadowball', 'willowisp', 'dazzlinggleam', 'sludgebomb'], item: 'spelltag'
    },
    {
      speciesNum: 448, speciesId: 'lucario', name: 'Lucario', types: ['Fighting', 'Steel'],
      moves: ['aurasphere', 'bulletpunch', 'doubleteam', 'reversal'], item: 'blackbelt'
    },
    {
      speciesNum: 149, speciesId: 'dragonite', name: 'Dragoran', types: ['Dragon', 'Flying'],
      moves: ['dracometeor', 'dragonclaw', 'hurricane', 'dragondance'], item: 'dragonfang'
    },
    {
      speciesNum: 475, speciesId: 'gallade', name: 'Galagladi', types: ['Psychic', 'Fighting'],
      moves: ['swordsdance', 'leafblade', 'furycutter', 'protect'], item: 'miracleseed',
      animeNote: "im Anime: Lauchzelot (Sirfetch'd)"
    },
    {
      speciesNum: 160, speciesId: 'feraligatr', name: 'Impergator', types: ['Water'],
      moves: ['icefang', 'crunch', 'dragonclaw', 'waterfall'], item: 'mysticwater',
      animeNote: 'im Anime: Pacifisimor (Dracovish)'
    }
  ]
};
