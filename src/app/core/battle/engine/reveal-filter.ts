import { Side } from '../battle-format';
import { BattlePokemon } from '../../models/pokemon.model';
import { TeamPokemon } from '../../models/team.model';
import { BattleEvent, EngineConfig, NpcMon, SeatAssignment, ViewPatch } from './events';

/**
 * Per-viewer view filtering (plan W3-A): what one seat's device may see of the
 * battle. A viewer playing engine side `player` / `opponent` gets its own
 * side complete and the other side reduced to revealed information; a
 * spectator (no seat in the battle) sees both sides that way. The host's own
 * screen never runs through this — it renders the real state.
 *
 * Reveal tracking lives on the party members themselves: `itemRevealed` /
 * `abilityRevealed` are set where the engine names an item or ability, and a
 * move becomes revealed when its holder uses it (`BattleState.revealMove`,
 * hooked where the presenter names the move). Natures never travel (they are
 * stripped from views and left out of other seats' start teams).
 *
 * One filter for views and patches: a full view is a valid patch, so both
 * the snapshot and every event patch go through {@link filterViewFor}, and a
 * patch can never leak what the matching snapshot hides.
 */

/** The engine side a viewer plays, or `spectator` for none. */
export type ViewerSide = Side | 'spectator';

/** The engine side a seat plays; `spectator` when the seat is not in the battle. */
export function viewerSideOf(seats: readonly SeatAssignment[], seat: number | null): ViewerSide {
  return seats.find((s) => s.seat === seat)?.side ?? 'spectator';
}

/** Whether `side` is hidden information for this viewer (own side stays complete). */
function isFoe(viewer: ViewerSide, side: ViewerSide): boolean {
  return viewer === 'spectator' || viewer !== side;
}

/**
 * One hidden party member: the shape the UI needs stays (species, HP,
 * status, types, stat stages), the held item keeps its type but is emptied
 * until revealed, an unrevealed ability is left out entirely. Each field is
 * decided on its own reveal flag.
 */
function hiddenMon(mon: BattlePokemon): BattlePokemon {
  const hideItem = mon.item != null && !mon.itemRevealed;
  const hideAbility = !!mon.ability && !mon.abilityRevealed;
  if (!hideItem && !hideAbility) return mon;
  const { item: _item, ability: _ability, ...rest } = mon;
  return {
    ...rest,
    ...(hideItem ? { item: null } : mon.item != null ? { item: mon.item } : {}),
    ...(hideAbility ? {} : mon.ability != null ? { ability: mon.ability } : {}),
  };
}

/** A hidden party member on a start team: no moves, item, ability or nature. */
function hiddenStartMon(mon: TeamPokemon): TeamPokemon {
  const { moves: _moves, item: _item, nature: _nature, ability: _ability, ...rest } = mon;
  return { ...rest, moves: [], item: null };
}

/** A hidden NPC party member (coop): like a start team member, without abilities. */
function hiddenNpcMon(mon: NpcMon): NpcMon {
  const { moves: _moves, item: _item, nature: _nature, ...rest } = mon;
  return { ...rest, moves: [], item: null };
}

/**
 * The view (or patch) one viewer may see: its own party complete, the other
 * side's party reduced to revealed items and abilities. Returns a copy; the
 * input (the host's real view) is never touched.
 */
export function filterViewFor(viewer: ViewerSide, view: ViewPatch): ViewPatch {
  const foe = (side: Side): boolean => isFoe(viewer, side);
  if (view.playerTeam === undefined && view.opponentTeam === undefined) return view;
  const out: ViewPatch = { ...view };
  if (view.playerTeam !== undefined && foe('player')) {
    out.playerTeam = view.playerTeam.map(hiddenMon);
  }
  if (view.opponentTeam !== undefined && foe('opponent')) {
    out.opponentTeam = view.opponentTeam.map(hiddenMon);
  }
  return out;
}

/**
 * One battle event as one viewer may see it: the presenter call stands (it
 * only ever names a move its holder just used), the patches inside are
 * filtered like the view. Returns the input event when it carries no patch.
 */
export function filterEventFor(viewer: ViewerSide, event: BattleEvent): BattleEvent {
  if (!event.patch && !event.swap) return event;
  return {
    ...event,
    ...(event.patch ? { patch: filterViewFor(viewer, event.patch) } : {}),
    ...(event.swap ? { swap: filterViewFor(viewer, event.swap) } : {}),
  };
}

/**
 * The `start` payload one seat's device may see: its own side's teams whole,
 * every other seat's team reduced (no moves, item, ability or nature), the
 * coop NPC's team likewise. `seat: null` is a spectator: every team reduced,
 * both sides (a spectator plays neither side, so it never receives unrevealed
 * items, abilities or unused moves of either side). The host keeps the
 * unfiltered config for its own screen and the engine. Returns a copy; the
 * input config is never touched.
 */
export function startConfigForSeat(config: EngineConfig, seat: number | null): EngineConfig {
  const viewer = viewerSideOf(config.seats, seat);
  const teamsOf = (teamSeat: number): TeamPokemon[] =>
    isFoe(viewer, viewerSideOf(config.seats, teamSeat))
      ? (config.teams[teamSeat] ?? []).map(hiddenStartMon)
      : (config.teams[teamSeat] ?? []);
  return {
    ...config,
    teams: Object.fromEntries(Object.keys(config.teams).map((key) => [key, teamsOf(Number(key))])),
    ...(config.npc ? { npc: { ...config.npc, team: config.npc.team.map(hiddenNpcMon) } } : {}),
  };
}
