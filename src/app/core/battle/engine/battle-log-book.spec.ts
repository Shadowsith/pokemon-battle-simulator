import { signal } from '@angular/core';
import { DamageCalcService } from '../../services/damage-calc.service';
import { L, LogLine } from '../log-line';
import { BattleLogBook, logRounds } from './battle-log-book';
import { BattleState } from './battle-state';
import { ViewTracker, applyView } from './battle-view';

describe('BattleLogBook', () => {
  it('records lines in order with their round', () => {
    const book = new BattleLogBook();
    book.record(L('a'), 0);
    book.record(L('b'), 1);
    expect(book.entries()).toEqual([
      { turn: 0, line: L('a') },
      { turn: 1, line: L('b') },
    ]);
  });

  it('skips null and a repeat of the same line object, but keeps equal new lines', () => {
    const book = new BattleLogBook();
    const line = L('battle.log.superEffective');
    book.record(line, 1);
    book.record(line, 1);
    book.record(null, 1);
    book.record(L('battle.log.superEffective'), 1);
    expect(book.entries().length).toBe(2);
  });

  it('clear forgets every line', () => {
    const book = new BattleLogBook();
    const line = L('a');
    book.record(line, 1);
    book.clear();
    expect(book.entries()).toEqual([]);
    book.record(line, 1);
    expect(book.entries().length).toBe(1);
  });

  it('keeps at most MAX_ENTRIES lines, dropping the oldest', () => {
    const book = new BattleLogBook();
    for (let i = 0; i < BattleLogBook.MAX_ENTRIES + 5; i++) book.record(L(`k${i}`), i);
    const entries = book.entries();
    expect(entries.length).toBe(BattleLogBook.MAX_ENTRIES);
    expect((entries[0].line as { key: string }).key).toBe('k5');
  });

  it('attach records every set and update on the signal', () => {
    const book = new BattleLogBook();
    let turn = 3;
    const log = book.attach(signal<LogLine | null>(null), () => turn);
    log.set(L('a'));
    turn = 4;
    log.update(() => L('b'));
    expect(log()).toEqual(L('b'));
    expect(book.entries()).toEqual([
      { turn: 3, line: L('a') },
      { turn: 4, line: L('b') },
    ]);
  });
});

describe('logRounds', () => {
  it('groups consecutive lines of one round', () => {
    const rounds = logRounds([
      { turn: 0, line: L('go') },
      { turn: 1, line: L('a') },
      { turn: 1, line: L('b') },
      { turn: 2, line: L('c') },
    ]);
    expect(rounds).toEqual([
      { turn: 0, lines: [L('go')] },
      { turn: 1, lines: [L('a'), L('b')] },
      { turn: 2, lines: [L('c')] },
    ]);
  });

  it('is empty without entries', () => {
    expect(logRounds([])).toEqual([]);
  });
});

describe('BattleState event log', () => {
  const calc = new DamageCalcService();

  it('records every log line with the current round and clears on a new battle', () => {
    const state = new BattleState(calc);
    state.log.set(L('battle.log.goPlayer'));
    state.turnCount = 1;
    state.log.set(L('battle.log.usesMove'));
    expect(state.logBook.entries().map((e) => e.turn)).toEqual([0, 1]);

    state.resetVolatiles();
    expect(state.logBook.entries()).toEqual([]);
    expect(state.turnCount).toBe(0);
  });

  it('a guest mirroring the view records the host lines with the host round', () => {
    const host = new BattleState(calc);
    const guest = new BattleState(calc);
    const tracker = new ViewTracker(host);
    applyView(guest, tracker.diff()!);

    host.turnCount = 2;
    host.log.set(L('battle.log.usesMove'));
    const patch = tracker.diff()!;
    expect(patch.turn).toBe(2);
    applyView(guest, patch);

    host.log.set(L('battle.log.superEffective'));
    applyView(guest, tracker.diff()!);

    expect(guest.logBook.entries()).toEqual([
      { turn: 2, line: L('battle.log.usesMove') },
      { turn: 2, line: L('battle.log.superEffective') },
    ]);
  });

  it('an older host without a round still feeds the guest log', () => {
    const guest = new BattleState(calc);
    applyView(guest, { log: L('battle.log.usesMove') });
    expect(guest.logBook.entries()).toEqual([{ turn: 0, line: L('battle.log.usesMove') }]);
  });
});
