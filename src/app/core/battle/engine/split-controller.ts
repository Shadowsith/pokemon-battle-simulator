import { Slot, SlotPos } from '../battle-format';
import { Command, CommandRequest, SideController } from './controller';

/**
 * One side of a multi battle (coop): each position has its own trainer and
 * so its own controller (this device's menu, a guest device, or the AI). The
 * engine still asks the side as a whole; this splits each question by
 * position, asks the owners in parallel and merges their answers.
 */
export class SplitController implements SideController {
  constructor(private readonly byPos: SideController[]) {}

  /** Hand position `pos` to another controller (the AI stands in for a partner who left). */
  replace(pos: SlotPos, controller: SideController): void {
    this.byPos[pos] = controller;
  }

  async chooseCommands(requests: CommandRequest[], announce: boolean): Promise<(Command | null)[]> {
    const owners = [...new Set(requests.map((r) => r.slot.pos))];
    const answers = await Promise.all(
      owners.map((pos) =>
        this.byPos[pos].chooseCommands(
          requests.filter((r) => r.slot.pos === pos),
          announce,
        ),
      ),
    );
    const cmds: (Command | null)[] = [];
    owners.forEach((pos, i) => (cmds[pos] = answers[i][pos] ?? null));
    return cmds;
  }

  chooseReplacement(slot: Slot, options: number[]): Promise<number> {
    return this.byPos[slot.pos].chooseReplacement(slot, options);
  }

  chooseBatonTaker(slot: Slot, options: number[]): Promise<number> {
    return this.byPos[slot.pos].chooseBatonTaker(slot, options);
  }

  choosePivotTaker(slot: Slot, options: number[]): Promise<number> {
    return this.byPos[slot.pos].choosePivotTaker(slot, options);
  }
}
