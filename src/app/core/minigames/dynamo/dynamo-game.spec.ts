import { MinigameSession } from '../minigame-session';
import { LocalSeat, NpcSeat } from '../seat-controller';
import { MinigameSetup, STEP_HZ } from '../minigame-types';
import { DYNAMO } from './dynamo-config';
import { DynamoGame, DynamoView } from './dynamo-game';
import { DynamoNpc } from './dynamo-npc';

const setup = (seed = 'dyn'): MinigameSetup => ({
  seed,
  seats: [0, 1, 2, 3].map((slot) => ({ slot, species: 25, kind: slot === 0 ? 'local' : 'npc' })),
});

const tap = (game: DynamoGame, slot = 0) => {
  game.input({ slot, button: DYNAMO.button, kind: 'down', step: game.stepIndex });
  game.input({ slot, button: DYNAMO.button, kind: 'up', step: game.stepIndex });
};

describe('DynamoGame', () => {
  it('a tap raises the charge, it leaks without taps', () => {
    const game = new DynamoGame(setup());
    tap(game);
    game.step();
    const charged = game.view(0).seats[0].charge;
    expect(charged).toBeGreaterThan(0);
    for (let i = 0; i < STEP_HZ; i++) game.step();
    expect(game.view(0).seats[0].charge).toBeLessThan(charged);
  });

  it('ignores taps closer together than the minimum interval', () => {
    const game = new DynamoGame(setup());
    tap(game);
    tap(game);
    expect(game.taps(0)).toBe(1);
    for (let i = 0; i < 3; i++) game.step();
    tap(game);
    expect(game.taps(0)).toBe(2);
  });

  it('charge is capped at the top level and the top lamp is reported once per climb', () => {
    const game = new DynamoGame(setup());
    const events: string[] = [];
    for (let i = 0; i < STEP_HZ * 4; i++) {
      if (i % 3 === 0) tap(game);
      events.push(...game.step().filter((e) => e.slot === 0).map((e) => e.kind));
    }
    expect(game.view(0).seats[0].charge).toBeLessThanOrEqual(DYNAMO.maxCharge);
    expect(events).toContain('topLamp');
    expect(events).toContain('lampUp');
  });

  it('score is the energy integral: steady tapping beats a long pause', () => {
    const steady = new DynamoGame(setup());
    const lazy = new DynamoGame(setup());
    for (let i = 0; i < STEP_HZ * 10; i++) {
      if (i % 8 === 0) {
        tap(steady);
        if (i < STEP_HZ * 3) tap(lazy);
      }
      steady.step();
      lazy.step();
    }
    expect(steady.view(0).scores[0]).toBeGreaterThan(lazy.view(0).scores[0]);
  });

  it('ends after 45 s with an end event and a ranking', () => {
    const game = new DynamoGame(setup());
    let end = false;
    while (!game.finished) end = game.step().some((e) => e.kind === 'end') || end;
    expect(end).toBeTrue();
    expect(game.stepIndex).toBe(45 * STEP_HZ);
    expect(game.results().length).toBe(4);
  });

  it('four NPCs: same seed gives the same result; harder NPCs score more', () => {
    const play = (seed: string, diff: 'easy' | 'hard') => {
      const game = new DynamoGame(setup(seed));
      const seats = [0, 1, 2, 3].map((s) => new NpcSeat<DynamoView>(new DynamoNpc(s, diff, seed)));
      new MinigameSession(game, seats).runToEnd();
      return game.view(0).scores;
    };
    expect(play('a', 'hard')).toEqual(play('a', 'hard'));
    const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
    expect(sum(play('b', 'hard'))).toBeGreaterThan(sum(play('b', 'easy')));
  });

  it('a local seat drops a second press while held', () => {
    const seat = new LocalSeat(0);
    seat.press('main');
    seat.press('main');
    seat.release('main');
    expect(seat.poll({} as DynamoView, 0).map((i) => i.kind)).toEqual(['down', 'up']);
  });
});
