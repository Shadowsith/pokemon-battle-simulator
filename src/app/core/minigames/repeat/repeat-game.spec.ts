import { MinigameSession } from '../minigame-session';
import { NpcSeat } from '../seat-controller';
import { MinigameSetup, STEP_HZ, STEP_MS, msToSteps } from '../minigame-types';
import { REPEAT } from './repeat-config';
import { RepeatGame, RepeatView } from './repeat-game';
import { RepeatNpc } from './repeat-npc';

const setup = (seed = 'repeat'): MinigameSetup => ({
  seed,
  seats: [0, 1, 2, 3].map((slot) => ({ slot, species: 35, kind: slot === 0 ? 'local' : 'npc' })),
});

const tap = (g: RepeatGame, button: string, slot = 0) => {
  g.input({ slot, button, kind: 'down', step: g.stepIndex });
  g.input({ slot, button, kind: 'up', step: g.stepIndex });
};

const stepTo = (g: RepeatGame, step: number) => {
  const ev = [];
  while (g.stepIndex < step && !g.finished) ev.push(...g.step());
  return ev;
};

/** Steps until the first input phase starts (show lead + startLen symbols). */
const firstInputStep = () => msToSteps(REPEAT.showLeadMs + REPEAT.startLen * REPEAT.symbolMs);

/** Plays the current round's sequence perfectly for slot 0 and runs until the round resolves. */
const playRound = (g: RepeatGame, slot = 0) => {
  const ev = [];
  const stepUntil = (pred: () => boolean, max = 20000) => {
    let n = 0;
    while (!pred() && !g.finished && n++ < max) ev.push(...g.step());
  };
  stepUntil(() => g.view(0).phase === 'input');
  const v = g.view(0);
  for (const sym of v.seq) {
    tap(g, REPEAT.buttons[sym], slot);
    ev.push(...stepTo(g, g.stepIndex + 4)); // past the tap debounce
  }
  const round = g.view(0).roundIndex;
  stepUntil(() => g.view(0).roundIndex > round);
  return ev;
};

describe('RepeatGame', () => {
  it('starts in the show phase with a start-length sequence and cues each symbol', () => {
    const g = new RepeatGame(setup());
    const v = g.view(0);
    expect(v.phase).toBe('show');
    expect(v.seq.length).toBe(REPEAT.startLen);
    const ev = stepTo(g, firstInputStep() + 1);
    expect(ev.filter((e) => e.kind === 'cue').length).toBe(REPEAT.startLen);
    expect(ev.some((e) => e.kind === 'inputStart')).toBeTrue();
    expect(g.view(0).phase).toBe('input');
  });

  it('a correct sequence scores +1 per symbol plus the completion bonus', () => {
    const g = new RepeatGame(setup());
    stepTo(g, firstInputStep() + 1);
    const ev = playRound(g, 0);
    expect(ev.filter((e) => e.kind === 'good' && e.slot === 0).length).toBe(REPEAT.startLen);
    expect(ev.some((e) => e.kind === 'complete' && e.slot === 0 && e.value === REPEAT.scoreComplete)).toBeTrue();
    expect(g.view(0).scores[0]).toBe(REPEAT.startLen * REPEAT.scoreSymbol + REPEAT.scoreComplete);
    expect(g.view(0).seats[0].resolved).toBe('correct');
  });

  it('a wrong tap scores nothing, emits wrong and stuns the seat for the next round', () => {
    const g = new RepeatGame(setup());
    stepTo(g, firstInputStep() + 1);
    const v = g.view(0);
    const wrong = (v.seq[0] + 1) % REPEAT.buttons.length;
    tap(g, REPEAT.buttons[wrong], 0);
    const ev = g.step();
    expect(ev.some((e) => e.kind === 'wrong' && e.slot === 0)).toBeTrue();
    expect(g.view(0).scores[0]).toBe(0);
    expect(g.view(0).seats[0].resolved).toBe('wrong');
    // Next round: stunned, inputs ignored.
    const next = stepTo(g, g.stepIndex + msToSteps(REPEAT.inputBaseMs + v.seq.length * REPEAT.inputPerSymbolMs) + 2);
    expect(g.view(0).phase).toBe('show');
    const r1 = g.view(0).roundIndex;
    const v2 = g.view(0); // next round: one symbol longer
    stepTo(g, g.stepIndex + msToSteps(REPEAT.showLeadMs + v2.seq.length * REPEAT.symbolMs) + 1);
    expect(g.view(0).phase).toBe('input');
    expect(g.view(0).seats[0].stunned).toBeTrue();
    tap(g, REPEAT.buttons[g.view(0).seq[0]], 0);
    g.step();
    expect(g.view(0).scores[0]).toBe(0);
    expect(g.stats(0).mistakes).toBe(1);
    expect(r1).toBe(1);
    expect(next.some((e) => e.kind === 'roundStart')).toBeTrue();
  });

  it('an unfinished sequence at the end of the input window counts as a mistake', () => {
    const g = new RepeatGame(setup());
    stepTo(g, firstInputStep() + 1);
    const v = g.view(0);
    tap(g, REPEAT.buttons[v.seq[0]], 0); // only the first symbol, then wait
    const ev = stepTo(g, g.stepIndex + msToSteps(REPEAT.inputBaseMs + v.seq.length * REPEAT.inputPerSymbolMs) + 2);
    expect(ev.some((e) => e.kind === 'wrong' && e.slot === 0)).toBeTrue();
    expect(g.view(0).scores[0]).toBe(REPEAT.scoreSymbol);
  });

  it('taps outside the input phase and repeat taps inside 40 ms are ignored', () => {
    const g = new RepeatGame(setup());
    tap(g, REPEAT.buttons[0], 0); // still show phase
    expect(g.view(0).scores[0]).toBe(0);
    stepTo(g, firstInputStep() + 1);
    const v = g.view(0);
    tap(g, REPEAT.buttons[v.seq[0]], 0);
    tap(g, REPEAT.buttons[v.seq[0]], 0); // same step: ignored
    expect(g.view(0).seats[0].cursor).toBe(1);
    expect(g.view(0).scores[0]).toBe(REPEAT.scoreSymbol);
  });

  it('the sequence grows each round up to maxLen, then slides', () => {
    // Long round so all rounds fit before the clock runs out.
    const g = new RepeatGame(setup(), 150_000);
    const lens: number[] = [g.view(0).seq.length];
    for (let i = 0; i < 20 && lens[lens.length - 1] < REPEAT.maxLen; i++) {
      playRound(g, 0);
      lens.push(g.view(0).seq.length);
    }
    expect(lens).toEqual(Array.from({ length: REPEAT.maxLen - REPEAT.startLen + 1 }, (_, i) => REPEAT.startLen + i));
    // One more round: slides by one, stays at maxLen.
    playRound(g, 0);
    expect(g.view(0).seq.length).toBe(REPEAT.maxLen);
  });

  it('ends after 45 s with an end event and a ranking', () => {
    const g = new RepeatGame(setup());
    let end = false;
    while (!g.finished) end = g.step().some((e) => e.kind === 'end') || end;
    expect(end).toBeTrue();
    expect(g.stepIndex).toBe(45 * STEP_HZ);
    expect(g.results().length).toBe(4);
  });

  it('four NPCs: same seed gives the same result; harder NPCs make fewer mistakes', () => {
    const play = (seed: string, diff: 'easy' | 'hard') => {
      const g = new RepeatGame(setup(seed));
      const seats = [0, 1, 2, 3].map((s) => new NpcSeat<RepeatView>(new RepeatNpc(s, diff, seed)));
      new MinigameSession(g, seats).runToEnd();
      return [0, 1, 2, 3].map((s) => g.stats(s));
    };
    expect(play('a', 'hard')).toEqual(play('a', 'hard'));
    const mistakes = (xs: { mistakes: number }[]) => xs.reduce((a, b) => a + b.mistakes, 0);
    expect(mistakes(play('b', 'easy'))).toBeGreaterThan(mistakes(play('b', 'hard')));
  });
});
