/**
 * Learnset lookup shared by the app and the dedicated server
 * (docs/multiplayer-server-concept.md, section A). Pure TypeScript, no Angular:
 * the app adapts `DexDataService`, the server builds one from the JSON file
 * `public/assets/data/learnsets-gen6.json` read with `fs`.
 */
export interface DexSource {
  /** @pkmn/sim move ids the species can legally run (empty for an unknown species). */
  learnset(speciesId: string): readonly string[];
}

/** A `DexSource` over an already loaded learnset table (species id → move ids). */
export function tableDexSource(table: Readonly<Record<string, readonly string[]>>): DexSource {
  return {
    learnset: (speciesId) => (Object.prototype.hasOwnProperty.call(table, speciesId) ? table[speciesId] : [])
  };
}
