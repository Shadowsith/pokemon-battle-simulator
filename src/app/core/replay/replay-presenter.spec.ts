import { BattlePresenter } from '../battle/engine/presenter';
import { ReplayPresenter } from './replay-presenter';
import { Move } from '../models/move.model';

/** A controllable stand-in for the page's presenter. */
class FakePresenter implements BattlePresenter {
  readonly calls: string[] = [];
  private gates: ((value: unknown) => void)[] = [];

  async wait(ms: number): Promise<void> {
    this.calls.push(`wait:${ms}`);
    await new Promise((resolve) => this.gates.push(resolve));
    this.calls.push('wait:done');
  }

  async playMove(move: Move, _user: never, _target: never, phase?: 'charge' | 'release'): Promise<void> {
    this.calls.push(`playMove:${move.id}:${phase ?? ''}`);
    await new Promise((resolve) => this.gates.push(resolve));
    this.calls.push('playMove:done');
  }

  moveSound(move: Move): void {
    this.calls.push(`moveSound:${move.id}`);
  }

  hitSound(effectiveness: number): void {
    this.calls.push(`hitSound:${effectiveness}`);
  }

  cry(dexId: number, faint?: boolean): void {
    this.calls.push(`cry:${dexId}:${!!faint}`);
  }

  stopMusic(): void {
    this.calls.push('stopMusic');
  }

  async hitFlash(): Promise<void> {}
  async dodge(): Promise<void> {}
  async blownAway(): Promise<void> {}
  async protect(): Promise<void> {}
  async guard(): Promise<void> {}
  async blocked(): Promise<void> {}
  async useItem(): Promise<void> {}
  async substitute(_slot: never, swap: () => void): Promise<void> {
    swap();
  }
  async substituteFade(_slot: never, swap: () => void): Promise<void> {
    swap();
  }
  hide(): void {}
  async prepareSendOut(): Promise<void> {}
  async sendOut(): Promise<void> {
    this.calls.push('sendOut');
  }
  async recall(): Promise<void> {
    this.calls.push('recall');
  }
  async faint(): Promise<void> {}
}

const MOVE = { id: 'flamethrower' } as unknown as Move;

/** Let queued microtasks (gate awaits, call starts) run. */
async function flush(times = 5): Promise<void> {
  for (let i = 0; i < times; i++) await Promise.resolve();
}

describe('ReplayPresenter', () => {
  it('passes calls through unchanged at 1x', async () => {
    const fake = new FakePresenter();
    const presenter = new ReplayPresenter(fake);
    void presenter.wait(100);
    await flush();
    expect(fake.calls).toEqual(['wait:100']);
  });

  it('scales the waits at 2x and 4x', async () => {
    const fake = new FakePresenter();
    const presenter = new ReplayPresenter(fake);
    presenter.setSpeed(2);
    void presenter.wait(100);
    presenter.setSpeed(4);
    void presenter.wait(100);
    await flush();
    expect(fake.calls).toEqual(['wait:50', 'wait:25']);
  });

  it('skips the long animations at 4x, but not their sounds', async () => {
    const fake = new FakePresenter();
    const presenter = new ReplayPresenter(fake);
    presenter.setSpeed(4);
    await presenter.playMove(MOVE, {} as never, {} as never);
    void presenter.sendOut({ side: 'player', pos: 0 });
    await flush();
    // No animation ran (the patches still applied, outside the presenter).
    expect(fake.calls).toEqual([]);
    presenter.moveSound(MOVE);
    presenter.hitSound(2);
    expect(fake.calls).toEqual(['moveSound:flamethrower', 'hitSound:2']);
  });

  it('pause holds the next call, never the one playing', async () => {
    const fake = new FakePresenter();
    const presenter = new ReplayPresenter(fake);
    void presenter.wait(10);
    await flush();
    presenter.pause(); // takes effect after the call that is playing
    void presenter.wait(10);
    await flush();
    expect(fake.calls).toEqual(['wait:10']); // the second call is held
    presenter.play();
    await flush();
    expect(fake.calls).toEqual(['wait:10', 'wait:10']); // released
  });

  it('retire freezes every later call for good', async () => {
    const fake = new FakePresenter();
    const presenter = new ReplayPresenter(fake);
    void presenter.wait(10);
    await flush();
    presenter.retire(); // a jump happened
    void presenter.wait(10);
    void presenter.cry(6);
    void presenter.playMove(MOVE, {} as never, {} as never);
    await flush();
    // The call in flight may finish; nothing new starts, sounds included.
    expect(fake.calls).toEqual(['wait:10']);
  });
});
