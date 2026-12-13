import { Side } from '../battle-format';
import { L, LogLine, LogParam } from '../log-line';
import { Perspective, SeatedLine } from './perspective';

/**
 * Lines the watched seat tells as its own ("Du…", "Dein…"): a spectator
 * reads them in third person with the watched trainer's name.
 */
const SPECTATOR_LINES: Record<string, (params: Record<string, LogParam>, watched: string) => LogLine> = {
  'battle.log.goPlayer': (p, watched) => L('battle.log.sendOutNpc', { npc: watched, names: p['names'] }),
  'battle.log.goAlone': (p, watched) => L('battle.log.sendOutNpc', { npc: watched, names: p['name'] }),
  'battle.log.teamFainted': (_p, watched) => L('battle.log.npcFainted', { npc: watched }),
  'battle.log.forfeit': (_p, watched) => L('battle.log.forfeitOther', { npc: watched }),
  'battle.log.teamPlayer': (_p, watched) => L('battle.log.spectator.teamOf', { name: watched }),
  'battle.log.bag.useSelf': (p, watched) => L('battle.log.bag.useNpc', { npc: watched, item: p['item'] }),
};

/**
 * The battle seen by a spectator watching `side` (the watched trainer's
 * seat): everything the {@link Perspective} mirror does for a player of that
 * seat, but the watched side's own lines are never told in second person —
 * the spectator is neither the player nor the partner.
 */
export class SpectatorPerspective extends Perspective {
  private readonly npcName: () => string;
  private readonly watchedName: () => string;

  /**
   * `npcName`: the trainer on the other side, as in {@link Perspective}.
   * `partnerName`: a second trainer on the watched side (coop), as there.
   * `watchedName`: the watched trainer, who stands where the "Du…" lines
   * would speak; they are told about them instead.
   */
  constructor(
    side: Side,
    npcName: () => string,
    partnerName?: (() => string) | null,
    watchedName?: () => string,
  ) {
    super(side, npcName, partnerName);
    this.npcName = npcName;
    this.watchedName = watchedName ?? npcName;
  }

  /**
   * The result line a spectator reads instead of win/lose: the winner's
   * name. `outcome` is the state's outcome, already seen from the watched
   * side by {@link Perspective.view}.
   */
  result(outcome: 'win' | 'loss' | null): LogLine | null {
    if (outcome === null) return null;
    return L('battle.result.spectator', { name: outcome === 'win' ? this.watchedName() : this.npcName() });
  }

  /** The watched seat's own lines become third person; nested lines follow. */
  protected override reline(line: SeatedLine): LogLine {
    const rewrite = SPECTATOR_LINES[line.key];
    return rewrite ? rewrite(line.params ?? {}, this.watchedName()) : line;
  }
}
