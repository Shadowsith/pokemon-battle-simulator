import { Injectable } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import {
  CHALLENGE_RUN_RULES,
  type RunRecoveryRules,
} from '../models/run-recovery-rules.model';
import { DEFAULT_RUN_OPTIONS, type RunOptions } from '../models/run-options.model';
import { toBattlePokemon } from '../models/battle-pokemon';
import { MOVE_LIBRARY, type Move } from '../models/move.model';
import { movesByIds } from '../../pages/battle/battle-defaults';
import { RunCarry, RunProgress, RunProgressService, sanitizeCarry } from './run-progress.service';
import type { RunMember } from '../models/trainer-run.model';

const MEMBERS: RunMember[] = [
  { trainerId: 'a', name: 'Ash', title: '', team: [] },
  { trainerId: 'b', name: 'Gary', title: '', team: [] },
  { trainerId: 'c', name: 'Champ', title: '', team: [], bag: { hyperpotion: 2 } },
];

interface TestRun extends RunProgress {
  label: string;
}

@Injectable()
class TestRunService extends RunProgressService<RunMember, TestRun> {
  readonly route = '/test-run';
  protected storageKey(): string {
    return 'pbs.testRun';
  }
  protected members(run: TestRun): readonly RunMember[] {
    return MEMBERS;
  }
  protected sanitizeRun(raw: Record<string, unknown>, progress: RunProgress): TestRun | null {
    return typeof raw['label'] === 'string' ? { ...progress, label: raw['label'] } : null;
  }
  start(options: RunOptions = DEFAULT_RUN_OPTIONS): void {
    this.begin({
      format: 'singles',
      index: 0,
      status: 'active',
      lostTo: null,
      carry: null,
      inventory: this.startInventory(options),
      options,
      label: 'test',
    });
  }
}

@Injectable()
class HpCarryRunService extends TestRunService {
  protected override modeRules(): RunRecoveryRules {
    return CHALLENGE_RUN_RULES;
  }
}

/** Challenge rules but fainted Pokémon are revived to full HP between fights. */
@Injectable()
class ReviveRunService extends TestRunService {
  protected override modeRules(): RunRecoveryRules {
    return { ...CHALLENGE_RUN_RULES, fainted: 'revive' };
  }
}

const carry = (): RunCarry => ({
  status: [{ major: 'par', toxicTurns: 0, sleepTurns: 0 }],
  pp: { '0:surf': 5 },
  hp: [120, 0, 80],
});

describe('RunProgressService (phase B)', () => {
  let svc: TestRunService;

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({ providers: [TestRunService] });
    svc = TestBed.inject(TestRunService);
  });

  it('starts with an empty inventory', () => {
    svc.start();
    expect(svc.run()?.inventory).toEqual({ money: 0, bag: {} });
  });

  it('pays prize money on a win: base × stage factor, double for the last fight', () => {
    svc.start();
    expect(svc.recordOutcome(true, carry())).toBe(1000);
    expect(svc.recordOutcome(true, carry())).toBe(1500);
    expect(svc.recordOutcome(true, carry())).toBe(4000);
    expect(svc.run()?.status).toBe('won');
    expect(svc.run()?.inventory.money).toBe(6500);
  });

  it('pays nothing on a loss and keeps the inventory', () => {
    svc.start();
    svc.recordOutcome(true, carry());
    expect(svc.recordOutcome(false, null)).toBe(0);
    expect(svc.run()?.status).toBe('lost');
    expect(svc.run()?.inventory.money).toBe(1000);
  });

  it('hands the remaining bag back into the run inventory (8.5)', () => {
    svc.start();
    svc.recordOutcome(true, carry(), { bag: { hyperpotion: 2, revive: 1 } });
    expect(svc.run()?.inventory.bag).toEqual({ hyperpotion: 2, revive: 1 });
    // A fight without a bag report keeps the carried bag.
    svc.recordOutcome(true, carry());
    expect(svc.run()?.inventory.bag).toEqual({ hyperpotion: 2, revive: 1 });
  });

  it('sanitizes a handed-back bag (unknown ids dropped, counts clamped)', () => {
    svc.start();
    svc.recordOutcome(true, carry(), { bag: { potion: 500, bogus: 3 } });
    expect(svc.run()?.inventory.bag).toEqual({ potion: 99 });
  });

  it('loads old saves without inventory / hp carry with defaults', () => {
    localStorage.setItem(
      'pbs.testRun',
      JSON.stringify({
        label: 'old',
        format: 'singles',
        index: 1,
        status: 'active',
        lostTo: null,
        carry: { status: [], pp: { '0:tackle': 3 } },
      })
    );
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({ providers: [TestRunService] });
    const reloaded = TestBed.inject(TestRunService);
    expect(reloaded.run()?.inventory).toEqual({ money: 0, bag: {} });
    expect(reloaded.run()?.options).toEqual(DEFAULT_RUN_OPTIONS);
    expect(reloaded.run()?.carry?.hp).toBeUndefined();
    expect(reloaded.run()?.carry?.pp['0:tackle']).toBe(3);
  });

  it('strips the hp carry and resets pp under the classic default rules', () => {
    svc.start();
    svc.recordOutcome(true, carry());
    expect(svc.run()?.carry?.hp).toBeUndefined();
    expect(svc.run()?.carry?.pp).toEqual({});
  });

  it('keeps hp carry across a reload when the options turn HP refresh off', () => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({ providers: [HpCarryRunService] });
    const hpSvc = TestBed.inject(HpCarryRunService);
    hpSvc.start({ ...DEFAULT_RUN_OPTIONS, refreshHp: false });
    hpSvc.recordOutcome(true, carry());
    expect(hpSvc.run()?.carry?.hp).toEqual([120, 0, 80]);
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({ providers: [HpCarryRunService] });
    const reloaded = TestBed.inject(HpCarryRunService);
    expect(reloaded.run()?.carry?.hp).toEqual([120, 0, 80]);
  });
});

describe('RunProgressService shop (phase B3)', () => {
  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({ providers: [HpCarryRunService] });
  });

  it('is closed under the classic rules and open under challenge rules', () => {
    const classic = new TestRunService();
    expect(classic.canShop()).toBe(false);
    const svc = TestBed.inject(HpCarryRunService);
    svc.start();
    expect(svc.canShop()).toBe(true);
    expect(svc.itemsAllowed()).toBe(true);
    expect(svc.run()?.inventory.money).toBe(CHALLENGE_RUN_RULES.startMoney);
  });

  it('buys and sells at half price, validating stock and funds', () => {
    const svc = TestBed.inject(HpCarryRunService);
    svc.start();
    expect(svc.buyItem('potion')).toBe(true);
    expect(svc.run()?.inventory).toEqual({ money: 700, bag: { potion: 1 } });
    expect(svc.buyItem('notanitem')).toBe(false);
    // Drain the wallet: 700 left, hyperpotion costs 1200.
    expect(svc.buyItem('hyperpotion')).toBe(false);
    expect(svc.sellItem('potion')).toBe(true);
    expect(svc.run()?.inventory).toEqual({ money: 850, bag: {} });
    expect(svc.sellItem('potion')).toBe(false);
  });

  it('restricts the shop stock to the rules', () => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({ providers: [StockRunService] });
    const svc = TestBed.inject(StockRunService);
    svc.start();
    expect(svc.shopStock().map((i) => i.id)).toEqual(['potion', 'revive']);
    expect(svc.buyItem('hyperpotion')).toBe(false);
    expect(svc.buyItem('potion')).toBe(true);
  });
});

@Injectable()
class StockRunService extends TestRunService {
  protected override modeRules(): RunRecoveryRules {
    return { ...CHALLENGE_RUN_RULES, shopStock: ['potion', 'revive'] };
  }
}

describe('RunProgressService out-of-battle bag (phase B, 8.3)', () => {
  const party = () => [
    toBattlePokemon({ speciesNum: 1, name: 'Bisasam', types: ['Grass'] }, () => 200, (_n, f) => f ?? 'Bisasam'),
  ];
  const movesets = () => [[...movesByIds(['tackle', 'surf'])]];
  const maxPp = (m: Move): number => 35;

  /** These tests need HP / PP to carry between fights (refresh off). */
  const CARRY = { ...DEFAULT_RUN_OPTIONS, refreshHp: false, refreshPp: false };

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({ providers: [HpCarryRunService] });
  });

  it('heals a damaged Pokémon and spends the item', () => {
    const svc = TestBed.inject(HpCarryRunService);
    svc.start(CARRY);
    svc.recordOutcome(true, {
      status: [{ major: null, toxicTurns: 0, sleepTurns: 0 }],
      pp: {},
      hp: [50],
    });
    // Wallet: 1000 start + 1000 prize = 2000; max revive (4000) is too expensive.
    expect(svc.buyItem('maxrevive')).toBe(false);
    expect(svc.buyItem('potion')).toBe(true);
    expect(svc.useItemOutOfBattle('potion', 0, null, party(), movesets(), maxPp)).toBe(true);
    expect(svc.run()?.carry?.hp?.[0]).toBe(70);
    expect(svc.run()?.inventory.bag).toEqual({});
  });

  it('revives a fainted Pokémon with a revive', () => {
    const svc = TestBed.inject(HpCarryRunService);
    svc.start(CARRY);
    svc.recordOutcome(true, { status: [{ major: null, toxicTurns: 0, sleepTurns: 0 }], pp: {}, hp: [0] });
    // Earn money for the revive (1500), then buy it.
    svc.recordOutcome(true, { status: [{ major: null, toxicTurns: 0, sleepTurns: 0 }], pp: {}, hp: [0] });
    expect(svc.buyItem('revive')).toBe(true);
    expect(svc.useItemOutOfBattle('revive', 0, null, party(), movesets(), maxPp)).toBe(true);
    expect(svc.run()?.carry?.hp?.[0]).toBe(100); // 50 % of 200
  });

  it('restores PP of one move with an ether', () => {
    const svc = TestBed.inject(HpCarryRunService);
    svc.start(CARRY);
    const c = { status: [{ major: null, toxicTurns: 0, sleepTurns: 0 }], pp: { '0:tackle': 5 }, hp: [200] };
    svc.recordOutcome(true, c);
    svc.recordOutcome(true, c); // wallet: 1000 + 1000 + 1500 = 3500
    expect(svc.buyItem('ether')).toBe(true);
    expect(svc.useItemOutOfBattle('ether', 0, 'tackle', party(), movesets(), maxPp)).toBe(true);
    expect(svc.run()?.carry?.pp['0:tackle']).toBe(15);
  });

  it('rejects useless items, X items and use when items are disallowed', () => {
    const svc = TestBed.inject(HpCarryRunService);
    svc.start(CARRY);
    svc.recordOutcome(true, { status: [{ major: null, toxicTurns: 0, sleepTurns: 0 }], pp: {}, hp: [200] });
    svc.buyItem('potion');
    // Full HP: a potion would have no effect.
    expect(svc.useItemOutOfBattle('potion', 0, null, party(), movesets(), maxPp)).toBe(false);
    expect(svc.run()?.inventory.bag).toEqual({ potion: 1 });
    expect(svc.useItemOutOfBattle('xattack', 0, null, party(), movesets(), maxPp)).toBe(false);
    const classic = new TestRunService();
    classic.start();
    expect(classic.itemsAllowed()).toBe(false);
    expect(classic.useItemOutOfBattle('potion', 0, null, party(), movesets(), maxPp)).toBe(false);
  });
});

describe('RunProgressService recovery rules (phase B4)', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('with HP carry on, fainted revive maps 0 HP to full', () => {
    TestBed.configureTestingModule({ providers: [ReviveRunService] });
    const svc = TestBed.inject(ReviveRunService);
    svc.start({ ...DEFAULT_RUN_OPTIONS, refreshHp: false, refreshPp: false });
    svc.recordOutcome(true, {
      status: [{ major: 'par', toxicTurns: 0, sleepTurns: 0 }],
      pp: { '0:surf': 5 },
      hp: [0],
    });
    const c = svc.run()?.carry;
    expect(c?.status[0].major).toBe('par'); // challenge carries status
    expect(c?.pp['0:surf']).toBe(5);
    expect(c?.hp?.[0]).toBeNull(); // fainted 'revive' → null = full HP
  });

  it('classic rules drop hp, status and pp entirely', () => {
    TestBed.configureTestingModule({ providers: [TestRunService] });
    const svc = TestBed.inject(TestRunService);
    svc.start();
    svc.recordOutcome(true, {
      status: [{ major: 'par', toxicTurns: 0, sleepTurns: 0 }],
      pp: { '0:surf': 5 },
      hp: [42],
    });
    const c = svc.run()?.carry;
    expect(c?.hp).toBeUndefined();
    expect(c?.status[0].major).toBeNull();
    expect(c?.pp).toEqual({});
  });
});

describe('RunProgressService run options (options card)', () => {
  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({ providers: [HpCarryRunService] });
  });

  it('refreshPp off carries spent PP, the default resets it', () => {
    const svc = TestBed.inject(HpCarryRunService);
    svc.start({ ...DEFAULT_RUN_OPTIONS, refreshPp: false });
    svc.recordOutcome(true, carry());
    expect(svc.run()?.carry?.pp['0:surf']).toBe(5);
    const svc2 = TestBed.inject(HpCarryRunService);
    svc2.reset();
    svc2.start();
    svc2.recordOutcome(true, carry());
    expect(svc2.run()?.carry?.pp).toEqual({});
  });

  it('the shop toggle turns the market off', () => {
    const svc = TestBed.inject(HpCarryRunService);
    svc.start({ ...DEFAULT_RUN_OPTIONS, shop: false });
    expect(svc.canShop()).toBe(false);
    expect(svc.buyItem('potion')).toBe(false);
    expect(svc.run()?.inventory.money).toBe(CHALLENGE_RUN_RULES.startMoney);
  });

  it('the npcItems toggle gates NPC item use', () => {
    const svc = TestBed.inject(HpCarryRunService);
    svc.start({ ...DEFAULT_RUN_OPTIONS, npcItems: false });
    expect(svc.npcItemsAllowed()).toBe(false);
    svc.reset();
    svc.start();
    expect(svc.npcItemsAllowed()).toBe(true);
  });
});

describe('sanitizeCarry (phase B0)', () => {
  it('reads the optional per-slot HP array and clamps it', () => {
    const c = sanitizeCarry({ status: [], pp: {}, hp: [42, -3, 1.9, 'x'] });
    expect(c?.hp).toEqual([42, 0, 1, 0]);
  });

  it('leaves hp undefined when the field is absent', () => {
    expect(sanitizeCarry({ status: [], pp: {} })?.hp).toBeUndefined();
    expect(sanitizeCarry(null)).toBeNull();
  });
});
