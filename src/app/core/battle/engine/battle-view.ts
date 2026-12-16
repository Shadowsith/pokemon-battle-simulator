import { BattlePokemon } from '../../models/pokemon.model';
import { BattleState } from './battle-state';
import { BattleView, ViewPatch } from './events';

const VIEW_KEYS: (keyof BattleView)[] = [
  'format',
  'phase',
  'outcome',
  // Before the log, so a guest records each line with its round.
  'turn',
  'log',
  'playerTeam',
  'opponentTeam',
  'activePlayer',
  'activeOpponent',
  'substitutes',
  'weather',
  'terrain',
  'trickRoom',
  'tailwind',
  'taunts',
  'leechSeed',
  'perishSong',
  'trappers',
  'playerConditions',
  'opponentConditions',
  'bags',
];

/**
 * The wire copy of one party: natures are hidden information (like an unrevealed
 * item), so they are stripped here — this view only ever travels to guests,
 * and only the host's engine computes with natures.
 */
function wireTeam(team: BattlePokemon[]): BattlePokemon[] {
  return team.map(({ nature: _nature, ...mon }) => mon);
}

/** The part of `state` a battle screen shows. */
export function viewOf(state: BattleState): BattleView {
  return {
    format: state.format(),
    phase: state.phase(),
    outcome: state.outcome(),
    turn: state.turnCount,
    log: state.log(),
    playerTeam: wireTeam(state.playerTeam()),
    opponentTeam: wireTeam(state.opponentTeam()),
    activePlayer: state.activePlayer(),
    activeOpponent: state.activeOpponent(),
    substitutes: state.substitutes(),
    weather: state.weather(),
    terrain: state.terrain(),
    trickRoom: state.trickRoom(),
    tailwind: state.tailwind(),
    taunts: state.taunts(),
    leechSeed: state.leechSeededBy(),
    perishSong: state.perishCounters(),
    trappers: state.trappers(),
    playerConditions: state.conditionsOf('player'),
    opponentConditions: state.conditionsOf('opponent'),
    bags: state.bagView(),
  };
}

/** Put the patched view fields into `state` (a guest mirroring the host). */
export function applyView(state: BattleState, patch: ViewPatch): void {
  if (patch.format !== undefined) state.format.set(patch.format);
  if (patch.phase !== undefined) state.phase.set(patch.phase);
  if (patch.outcome !== undefined) state.outcome.set(patch.outcome);
  if (patch.turn !== undefined) state.turnCount = patch.turn;
  if (patch.log !== undefined) state.log.set(patch.log);
  if (patch.playerTeam !== undefined) state.playerTeam.set(patch.playerTeam);
  if (patch.opponentTeam !== undefined) state.opponentTeam.set(patch.opponentTeam);
  if (patch.activePlayer !== undefined) state.activePlayer.set(patch.activePlayer);
  if (patch.activeOpponent !== undefined) state.activeOpponent.set(patch.activeOpponent);
  if (patch.substitutes !== undefined) state.substitutes.set(patch.substitutes);
  if (patch.weather !== undefined) state.weather.set(patch.weather);
  if (patch.terrain !== undefined) state.terrain.set(patch.terrain);
  if (patch.trickRoom !== undefined) state.trickRoom.set(patch.trickRoom);
  if (patch.tailwind !== undefined) state.tailwind.set(patch.tailwind);
  if (patch.taunts !== undefined) state.taunts.set(patch.taunts);
  if (patch.leechSeed !== undefined) state.leechSeededBy.set(patch.leechSeed);
  if (patch.perishSong !== undefined) state.perishCounters.set(patch.perishSong);
  if (patch.trappers !== undefined) state.trappers.set(patch.trappers);
  if (patch.playerConditions !== undefined) state.setSideConditions('player', patch.playerConditions);
  if (patch.opponentConditions !== undefined)
    state.setSideConditions('opponent', patch.opponentConditions);
  if (patch.bags !== undefined) state.setBags(patch.bags);
}

/** Remembers the last view sent and yields only the fields that changed since. */
export class ViewTracker {
  private readonly sent = new Map<keyof BattleView, string>();

  constructor(private readonly state: BattleState) {}

  /** The changed fields since the previous call (the first call: everything); undefined when nothing changed. */
  diff(): ViewPatch | undefined {
    const view = viewOf(this.state);
    const patch: Record<string, unknown> = {};
    let changed = false;
    for (const key of VIEW_KEYS) {
      const json = JSON.stringify(view[key]);
      if (this.sent.get(key) === json) continue;
      this.sent.set(key, json);
      patch[key] = view[key];
      changed = true;
    }
    return changed ? (patch as ViewPatch) : undefined;
  }
}
