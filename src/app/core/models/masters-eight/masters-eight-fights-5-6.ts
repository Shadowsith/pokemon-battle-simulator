import type { MasterMember } from './masters-eight.model';

/**
 * Fights 5–6: the semifinal losers (EP1211, EP1214). Diantha and Cynthia both
 * fought a full 6 vs 6 in the anime, so their teams are their exact teams.
 */

export const DIANTHA: MasterMember = {
  trainerId: 'diantha-masters',
  name: 'Diantha',
  title: 'Champion von Kalos',
  rank: 5,
  gen: 6,
  quarterTeam: [2, 3, 5],
  team: [
    {
      speciesNum: 701, speciesId: 'hawlucha', name: 'Resladero', types: ['Fighting', 'Flying'],
      moves: ['flyingpress', 'xscissor', 'swordsdance', 'skyattack'], item: 'blackbelt'
    },
    {
      speciesNum: 697, speciesId: 'tyrantrum', name: 'Monargoras', types: ['Rock', 'Dragon'],
      moves: ['hyperbeam', 'dragonclaw', 'headsmash', 'crunch'], item: 'rockgem'
    },
    {
      speciesNum: 699, speciesId: 'aurorus', name: 'Amagarga', types: ['Rock', 'Ice'],
      moves: ['blizzard', 'avalanche', 'lightscreen', 'reflect'], item: 'nevermeltice'
    },
    {
      speciesNum: 711, speciesId: 'gourgeist', name: 'Pumpdjinn', types: ['Ghost', 'Grass'],
      moves: ['trickortreat', 'shadowsneak', 'phantomforce', 'seedbomb'], item: 'spelltag'
    },
    {
      speciesNum: 706, speciesId: 'goodra', name: 'Viscogon', types: ['Dragon'],
      moves: ['flamethrower', 'dragonpulse', 'thunderbolt', 'muddywater'], item: 'dragonfang'
    },
    {
      speciesNum: 282, speciesId: 'gardevoir', name: 'Guardevoir', types: ['Psychic', 'Fairy'],
      moves: ['moonblast', 'psychic', 'shadowball', 'thunderbolt'], item: 'pixieplate'
    }
  ]
};

export const CYNTHIA: MasterMember = {
  trainerId: 'cynthia-masters',
  name: 'Cynthia',
  title: 'Champion von Sinnoh',
  rank: 2,
  gen: 4,
  quarterTeam: [4, 5, 0],
  team: [
    {
      speciesNum: 445, speciesId: 'garchomp', name: 'Knakrack', types: ['Dragon', 'Ground'],
      moves: ['dracometeor', 'dragonclaw', 'dragonpulse', 'stealthrock'], item: 'dragonfang'
    },
    {
      speciesNum: 442, speciesId: 'spiritomb', name: 'Kryppuk', types: ['Ghost', 'Dark'],
      moves: ['suckerpunch', 'hypnosis', 'dreameater', 'destinybond'], item: 'spelltag'
    },
    {
      speciesNum: 407, speciesId: 'roserade', name: 'Roserade', types: ['Grass', 'Poison'],
      moves: ['leafstorm', 'seedbomb', 'sludgebomb', 'shadowball'], item: 'poisonbarb'
    },
    {
      speciesNum: 468, speciesId: 'togekiss', name: 'Togekiss', types: ['Fairy', 'Flying'],
      moves: ['airslash', 'zenheadbutt', 'aerialace', 'aurasphere'], item: 'pixieplate'
    },
    {
      speciesNum: 423, speciesId: 'gastrodon', name: 'Gastrodon', types: ['Water', 'Ground'],
      moves: ['muddywater', 'earthpower', 'stoneedge', 'raindance'], item: 'softsand'
    },
    {
      speciesNum: 350, speciesId: 'milotic', name: 'Milotic', types: ['Water'],
      moves: ['hydropump', 'captivate', 'irontail', 'icebeam'], item: 'mysticwater'
    }
  ]
};
