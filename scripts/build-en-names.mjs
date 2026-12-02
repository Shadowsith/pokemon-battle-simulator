// Builds the English game-content names that complete the i18n story, from the
// bundled @pkmn/sim Gen 6 dex (offline, no network), into src/app/core/models/:
//
//   species-names.en.ts   SPECIES_NAMES_EN: { <num>: "<english name>" }  dex 1-721
//   move-names.en.ts      MOVE_NAMES_EN: { <showdownId>: "<english name>" } for MOVE_LIBRARY
//   item-names.en.ts      ITEM_NAMES_EN / ITEM_DESCS_EN: { <id>: … } for ITEM_TABLE
//
// The German names stay the canonical stored form (teams, exports); these maps
// are only used to render the active UI language.
//
// Run with: node scripts/build-en-names.mjs

import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { Dex } from '@pkmn/sim';

const DEX = Dex.forGen(6);
const MODELS = path.resolve('src/app/core/models');
const MOVE_MODEL = path.join(MODELS, 'move.model.ts');
const ITEM_TABLE = path.join(MODELS, 'item-table.ts');

const TYPE_EN = {
  Normal: 'Normal', Fire: 'Fire', Water: 'Water', Electric: 'Electric', Grass: 'Grass', Ice: 'Ice',
  Fighting: 'Fighting', Poison: 'Poison', Ground: 'Ground', Flying: 'Flying', Psychic: 'Psychic',
  Bug: 'Bug', Rock: 'Rock', Ghost: 'Ghost', Dragon: 'Dragon', Dark: 'Dark', Steel: 'Steel', Fairy: 'Fairy'
};

const TYPE_BOOSTERS = {
  Normal: 'silkscarf', Fire: 'charcoal', Water: 'mysticwater', Electric: 'magnet', Grass: 'miracleseed',
  Ice: 'nevermeltice', Fighting: 'blackbelt', Poison: 'poisonbarb', Ground: 'softsand', Flying: 'sharpbeak',
  Psychic: 'twistedspoon', Bug: 'silverpowder', Rock: 'hardstone', Ghost: 'spelltag', Dragon: 'dragonfang',
  Dark: 'blackglasses', Steel: 'metalcoat', Fairy: 'pixieplate'
};
const GEMS = {
  Normal: 'normalgem', Fire: 'firegem', Water: 'watergem', Electric: 'electricgem', Grass: 'grassgem',
  Ice: 'icegem', Fighting: 'fightinggem', Poison: 'poisongem', Ground: 'groundgem', Flying: 'flyinggem',
  Psychic: 'psychicgem', Bug: 'buggem', Rock: 'rockgem', Ghost: 'ghostgem', Dragon: 'dragongem',
  Dark: 'darkgem', Steel: 'steelgem'
};
const RESIST_BERRIES = {
  Fire: 'occaberry', Water: 'passhoberry', Electric: 'wacanberry', Grass: 'rindoberry', Ice: 'yacheberry',
  Fighting: 'chopleberry', Poison: 'kebiaberry', Ground: 'shucaberry', Flying: 'cobaberry',
  Psychic: 'payapaberry', Bug: 'tangaberry', Rock: 'chartiberry', Ghost: 'kasibberry', Dragon: 'habanberry',
  Dark: 'colburberry', Steel: 'babiriberry', Normal: 'chilanberry', Fairy: 'roseliberry'
};

const STAT_EN = { atk: 'Attack', def: 'Defense', spa: 'Sp. Attack', spd: 'Sp. Defense', spe: 'Speed' };
const CURE_EN = { par: 'paralysis', slp: 'sleep', psn: 'poison', tox: 'poison', brn: 'burn', frz: 'freeze', confusion: 'confusion' };

/** English one-line descriptions, mirroring the German ones in build-item-table.mjs. */
function englishDesc(id) {
  for (const [type, itemId] of Object.entries(TYPE_BOOSTERS))
    if (itemId === id) return `Powers up ${TYPE_EN[type]}-type moves by 20%.`;
  for (const [type, itemId] of Object.entries(GEMS))
    if (itemId === id) return `Powers up the first ${TYPE_EN[type]}-type move by 30%. One use.`;
  for (const [type, itemId] of Object.entries(RESIST_BERRIES))
    if (itemId === id)
      return type === 'Normal'
        ? 'Halves the damage of a Normal-type move. One use.'
        : `Halves one super-effective ${TYPE_EN[type]}-type hit. One use.`;
  switch (id) {
    case 'sitrusberry': return 'Restores ¼ of max HP at half HP. One use.';
    case 'oranberry': return 'Restores 10 HP at half HP. One use.';
    case 'cheriberry': case 'chestoberry': case 'pechaberry': case 'rawstberry':
    case 'aspearberry': case 'persimberry': {
      const cures = { cheriberry: 'par', chestoberry: 'slp', pechaberry: 'psn', rawstberry: 'brn', aspearberry: 'frz', persimberry: 'confusion' };
      return `Cures ${CURE_EN[cures[id]]}. One use.`;
    }
    case 'lumberry': return 'Cures any status problem and confusion. One use.';
    case 'salacberry': case 'liechiberry': case 'petayaberry': case 'ganlonberry': case 'apicotberry': {
      const stat = { salacberry: 'spe', liechiberry: 'atk', petayaberry: 'spa', ganlonberry: 'def', apicotberry: 'spd' };
      return `Raises ${STAT_EN[stat[id]]} at ¼ HP. One use.`;
    }
    case 'starfberry': return 'Sharply raises a random stat at ¼ HP. One use.';
    case 'jabocaberry': return 'A physical attacker loses ⅛ of its HP. One use.';
    case 'rowapberry': return 'A special attacker loses ⅛ of its HP. One use.';
    case 'leftovers': return 'Restores 1/16 of max HP at the end of each turn.';
    case 'blacksludge': return 'Poison types: +1/16 HP per turn, others lose ⅛.';
    case 'lifeorb': return 'Moves +30% power, but each hit costs 1/10 of max HP.';
    case 'choiceband': return 'Attack ×1.5, but only one move can be used.';
    case 'choicespecs': return 'Sp. Attack ×1.5, but only one move can be used.';
    case 'choicescarf': return 'Speed ×1.5, but only one move can be used.';
    case 'focussash': return 'Survives a one-hit KO at full HP with 1 HP. One use.';
    case 'expertbelt': return 'Super-effective moves +20%.';
    case 'muscleband': return 'Physical moves +10%.';
    case 'wiseglasses': return 'Special moves +10%.';
    case 'eviolite': return 'Defense and Sp. Defense ×1.5 while it can still evolve.';
    case 'assaultvest': return 'Sp. Defense ×1.5, but no status moves.';
    case 'rockyhelmet': return 'A contact attacker loses ⅙ of its HP.';
    case 'airballoon': return 'Immune to Ground-type moves until hit.';
    case 'brightpowder': return 'Incoming moves are less accurate (×0.9).';
    case 'widelens': return 'Own moves are more accurate (×1.1).';
    case 'powerherb': return 'Two-turn moves are used instantly. One use.';
    case 'whiteherb': return 'Restores lowered stats. One use.';
    case 'shellbell': return 'Restores ⅛ of the damage dealt as HP.';
    default: return '';
  }
}

function tsMap(entries, comment) {
  const body = entries.map(([k, v]) => `  ${JSON.stringify(k)}: ${JSON.stringify(v)}`).join(',\n');
  return `// AUTO-GENERATED by scripts/build-en-names.mjs - do not edit by hand.\n// ${comment}\n\n${body}\n`;
}

async function main() {
  // --- species: national dex 1-721, same filter as build-team-data.mjs ---
  const species = DEX.species
    .all()
    .filter((s) => s.num >= 1 && s.num <= 721 && s.gen <= 6 && !s.forme && !s.isNonstandard)
    .sort((a, b) => a.num - b.num)
    .map((s) => [String(s.num), s.name]);
  const speciesTs = `// AUTO-GENERATED by scripts/build-en-names.mjs - do not edit by hand.
// English species names for national dex 1-721 (@pkmn/sim Gen 6 dex).

export const SPECIES_NAMES_EN: Record<number, string> = {
${species.map(([n, name]) => `  ${n}: ${JSON.stringify(name)}`).join(',\n')}
};

/** English name for a national dex number, falling back to \`fallback\` then "#<num>". */
export function englishSpeciesName(num: number, fallback?: string): string {
  return SPECIES_NAMES_EN[num] ?? fallback ?? \`#\${num}\`;
}
`;
  await writeFile(path.join(MODELS, 'species-names.en.ts'), speciesTs);

  // --- moves: every MOVE_LIBRARY showdownId, English name from the dex ---
  const src = await readFile(MOVE_MODEL, 'utf8');
  const moveIds = [...src.matchAll(/\bshowdownId: '([a-z0-9]+)'/g)].map((m) => m[1]);
  const moves = [];
  const missing = [];
  for (const id of moveIds) {
    const m = DEX.moves.get(id);
    if (!m.exists) missing.push(id);
    else moves.push([id, m.name]);
  }
  if (missing.length) console.warn(`warning: no dex entry for ${missing.length} move ids: ${missing.join(', ')}`);
  const movesTs = `// AUTO-GENERATED by scripts/build-en-names.mjs - do not edit by hand.
// English move names (@pkmn/sim Gen 6 dex), keyed by canonical showdown id.

export const MOVE_NAMES_EN: Record<string, string> = {
${moves.map(([id, name]) => `  ${JSON.stringify(id)}: ${JSON.stringify(name)}`).join(',\n')}
};
`;
  await writeFile(path.join(MODELS, 'move-names.en.ts'), movesTs);

  // --- items: every ITEM_TABLE id, English name from the dex + curated desc ---
  const itemSrc = await readFile(ITEM_TABLE, 'utf8');
  const itemIds = [...itemSrc.matchAll(/\n    id: '([a-z0-9]+)',/g)].map((m) => m[1]);
  const names = [];
  const descs = [];
  for (const id of itemIds) {
    const item = DEX.items.get(id);
    names.push([id, item.exists ? item.name : id]);
    descs.push([id, englishDesc(id) || (item.exists ? item.desc : '')]);
  }
  const itemsTs = `// AUTO-GENERATED by scripts/build-en-names.mjs - do not edit by hand.
// English item names (@pkmn/sim Gen 6 dex) and one-line descriptions, keyed by item id.

export const ITEM_NAMES_EN: Record<string, string> = {
${tsMap(names, '').trim()}
};

export const ITEM_DESCS_EN: Record<string, string> = {
${tsMap(descs, '').trim()}
};
`;
  await writeFile(path.join(MODELS, 'item-names.en.ts'), itemsTs);

  console.log(
    `Wrote ${species.length} species, ${moves.length} moves, ${itemIds.length} items (en) to ${path.relative(process.cwd(), MODELS)}`
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
