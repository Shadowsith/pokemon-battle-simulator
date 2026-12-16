import { Injectable, inject, signal } from '@angular/core';
import {
  parseSimulationFile,
  sanitizeSavedSimulation,
  simulationFileName,
  toSimulationFile,
  type SavedSimulation,
} from '../simulator/simulation-file';
import { TeamFileService } from './team-file.service';

const STORE_KEY = 'pbs.simulations';
/** Saved results kept at most (oldest dropped first). */
export const MAX_SAVED_SIMULATIONS = 50;

/**
 * Simulation results the player keeps (localStorage, newest first) plus
 * JSON export / import through the same file helper as the team files.
 */
@Injectable({ providedIn: 'root' })
export class SimulationStoreService {
  private readonly files = inject(TeamFileService);
  private readonly _saved = signal<SavedSimulation[]>(this.load());
  readonly saved = this._saved.asReadonly();
  /** False when the last save didn't fit into storage. */
  readonly persisted = signal(true);

  get(id: string): SavedSimulation | null {
    return this._saved().find((s) => s.id === id) ?? null;
  }

  /** Saves (or overwrites by id) a result under `name`. Returns the stored copy. */
  save(sim: SavedSimulation, name: string): SavedSimulation {
    const stored: SavedSimulation = { ...sim, name: name.trim().slice(0, 80) || sim.name };
    this._saved.update((list) => [stored, ...list.filter((s) => s.id !== sim.id)].slice(0, MAX_SAVED_SIMULATIONS));
    this.persist();
    return stored;
  }

  remove(id: string): void {
    this._saved.update((list) => list.filter((s) => s.id !== id));
    this.persist();
  }

  /** Writes the result as a JSON file (download / share sheet). */
  export(sim: SavedSimulation): Promise<void> {
    return this.files.save(simulationFileName(sim), JSON.stringify(toSimulationFile(sim), null, 2));
  }

  /** Reads an exported file; null when it isn't a simulation. Does not save it. */
  async import(file: File): Promise<SavedSimulation | null> {
    return parseSimulationFile(await this.files.read(file));
  }

  private persist(): void {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify(this._saved()));
      this.persisted.set(true);
    } catch {
      this.persisted.set(false);
    }
  }

  private load(): SavedSimulation[] {
    try {
      const raw = localStorage.getItem(STORE_KEY);
      const parsed: unknown = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed)
        ? parsed.map(sanitizeSavedSimulation).filter((s): s is SavedSimulation => s !== null)
        : [];
    } catch {
      return [];
    }
  }
}
