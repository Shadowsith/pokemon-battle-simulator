// Builds the static data the team builder needs, from @pkmn/sim's bundled
// Gen 6 dex, into public/assets/data/:
//
//   species-gen6.json    [{ num, id, name, types, fullyEvolved, legendary, evoStage, evos }]
//                        national dex 1-721
//   moves-gen6.json      { id: { name, type, category, bp, pp } }
//   learnsets-gen6.json  { speciesId: [moveId, ...] }
//   learnsets-natural-gen6.json  { speciesId: [moveId, ...] } - level-up / evolution
//                        moves only (Gen 1-6, the species or a pre-evolution; Natural Cup)
//
// A move is listed for a species when the species (or any pre-evolution) can
// learn it in ANY generation (level-up, TM/HM, tutor or egg), as long as the
// move itself is a Gen 1-6 move the battle engine supports (present in
// MOVE_LIBRARY). So e.g. Umbreon lists Crunch, which it only gains by TM from
// Gen 8 on - the move existed in Gen 1-5, and Umbreon can learn it.
// Smeargle gets the full move pool (Sketch).
//
// Run with: node scripts/build-team-data.mjs

import { readFile, mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { Dex } from '@pkmn/sim';

const DEX = Dex.forGen(6);
const OUT_DIR = path.resolve('public/assets/data');
const MODEL_FILE = path.resolve('src/app/core/models/move.model.ts');
const SPECIES_NAMES_DE = path.resolve('scripts/species-names.de.json');

const CATEGORY = { Physical: 'phys', Special: 'spec', Status: 'status' };

/**
 * MOVE_LIBRARY is the battle engine's move set and carries the German names /
 * Gen 6 types the rest of the app shows. Parse it so the team builder speaks
 * the same language.
 */
async function supportedMoves() {
  const src = await readFile(MODEL_FILE, 'utf8');
  const map = new Map();
  const re = /\bname: '([^']+)',[^}]*?\btype: '([^']+)',[^}]*?\bshowdownId: '([a-z0-9]+)'/g;
  for (const m of src.matchAll(re)) {
    map.set(m[3], { name: m[1], type: m[2] });
  }
  return map;
}

/**
 * Every Gen 1-6 move (present in `supported`) the species or a pre-evolution
 * can learn in any generation.
 */
async function legalMoves(speciesId, supported) {
  if (speciesId === 'smeargle') return [...supported.keys()].sort();
  return collectMoves(speciesId, supported, () => true);
}

/**
 * Moves the species or a pre-evolution learns "by itself": by level-up (`L`)
 * or on evolution (`R`) in Gen 1-6. No TM/HM, tutor, egg or event moves.
 */
async function naturalMoves(speciesId, supported) {
  return collectMoves(speciesId, supported, (sources) =>
    sources.some((src) => Number(src[0]) <= 6 && (src[1] === 'L' || src[1] === 'R'))
  );
}

/** Every supported move of the species' line whose learn sources pass `accept`. */
async function collectMoves(speciesId, supported, accept) {
  const out = new Set();
  const seen = new Set();
  let species = DEX.species.get(speciesId);
  while (species && species.exists && !seen.has(species.id)) {
    seen.add(species.id);
    const data = await DEX.learnsets.get(species.id);
    if (data && data.learnset) {
      for (const [moveId, sources] of Object.entries(data.learnset)) {
        if (supported.has(moveId) && accept(sources)) out.add(moveId);
      }
    }
    species = species.prevo ? DEX.species.get(species.prevo) : null;
  }
  return [...out].sort();
}

/** 1 + the number of pre-evolutions (Pichu 1, Pikachu 2, Raichu 3). */
function evoStage(species) {
  let stage = 1;
  let s = species;
  while (s.prevo) {
    s = DEX.species.get(s.prevo);
    if (!s.exists) break;
    stage++;
  }
  return stage;
}

async function main() {
  await mkdir(OUT_DIR, { recursive: true });
  const supported = await supportedMoves();

  // moves - German name + Gen 6 type from MOVE_LIBRARY, mechanics from the dex
  const moves = {};
  for (const [id, lib] of [...supported].sort((a, b) => a[0].localeCompare(b[0]))) {
    const m = DEX.moves.get(id);
    if (!m.exists) continue;
    moves[id] = {
      name: lib.name,
      type: lib.type,
      category: CATEGORY[m.category] ?? 'status',
      bp: m.basePower || 0,
      pp: m.pp
    };
  }

  // species (base national dex 1-721, no alternate formes) - German names
  const deNames = JSON.parse(await readFile(SPECIES_NAMES_DE, 'utf8'));
  const species = DEX.species
    .all()
    .filter((s) => s.num >= 1 && s.num <= 721 && s.gen <= 6 && !s.forme && !s.isNonstandard)
    .sort((a, b) => a.num - b.num)
    .map((s) => ({
      num: s.num,
      id: s.id,
      name: deNames[s.num] ?? s.name,
      types: s.types,
      // `nfe` = "not fully evolved"; the NPC team roll only draws from final stages.
      fullyEvolved: !s.nfe,
      // Legendary / Mythical / Sub-Legendary - the NPC roll can be told to skip these.
      legendary: (s.tags ?? []).some((t) => /Legendary|Mythical/.test(t)),
      // 1 = no pre-evolution, 2 = one, 3 = two (cup rules: Junior / Rising Cup).
      evoStage: evoStage(s),
      // Dex numbers of the direct Gen 1-6 evolutions (Region Cups: final stage within a region).
      evos: (s.evos ?? [])
        .map((id) => DEX.species.get(id))
        .filter((e) => e.exists && e.num >= 1 && e.num <= 721 && e.gen <= 6 && !e.forme)
        .map((e) => e.num)
    }));

  // learnsets
  const learnsets = {};
  const natural = {};
  let empty = 0;
  for (const s of species) {
    const list = await legalMoves(s.id, supported);
    learnsets[s.id] = list;
    if (!list.length) empty++;
    natural[s.id] = await naturalMoves(s.id, supported);
  }

  await writeFile(path.join(OUT_DIR, 'moves-gen6.json'), JSON.stringify(moves) + '\n');
  await writeFile(path.join(OUT_DIR, 'species-gen6.json'), JSON.stringify(species) + '\n');
  await writeFile(path.join(OUT_DIR, 'learnsets-gen6.json'), JSON.stringify(learnsets) + '\n');
  await writeFile(path.join(OUT_DIR, 'learnsets-natural-gen6.json'), JSON.stringify(natural) + '\n');

  const avg = Math.round(
    Object.values(learnsets).reduce((n, l) => n + l.length, 0) / species.length
  );
  console.log(
    `Wrote ${Object.keys(moves).length} moves, ${species.length} species, ` +
      `learnsets (avg ${avg} moves/species, ${empty} empty) to ${path.relative(process.cwd(), OUT_DIR)}`
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
