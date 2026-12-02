import { TestBed } from '@angular/core/testing';
import {
  provideTranslateLoader,
  provideTranslateService,
  TranslateNoOpLoader,
} from '@ngx-translate/core';
import { DamageCalcService, damageRoll } from './damage-calc.service';
import { seededRng } from '../battle/engine/rng';
import { StatusService } from './status.service';
import { MOVE_LIBRARY, Move } from '../models/move.model';
import { BattlePokemon, freshBoosts, freshStatus } from '../models/pokemon.model';

const move = (id: string): Move => MOVE_LIBRARY.find((m) => m.showdownId === id)!;

function mon(dexId: number, patch: Partial<BattlePokemon> = {}): BattlePokemon {
  return {
    dexId,
    name: `#${dexId}`,
    maxHp: 320,
    currentHp: 320,
    types: [],
    status: freshStatus(),
    boosts: freshBoosts(),
    ...patch,
  };
}

describe('Gen 8 battle mechanics', () => {
  let calc: DamageCalcService;
  let status: StatusService;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideTranslateService({ loader: provideTranslateLoader(TranslateNoOpLoader) })],
    });
    calc = TestBed.inject(DamageCalcService);
    status = TestBed.inject(StatusService);
  });

  it('paralysis halves Speed (Gen 7+), not quarters it', () => {
    const healthy = mon(149); // Dragonite
    const para = mon(149, { status: { ...freshStatus(), major: 'par' } });
    expect(calc.effectiveSpeed(para)).toBeCloseTo(calc.effectiveSpeed(healthy) * 0.5, 5);
  });

  it('flags Hyper Beam & co. as recharge moves', () => {
    expect(calc.needsRecharge(move('hyperbeam'))).toBe(true);
    expect(calc.needsRecharge(move('gigaimpact'))).toBe(true);
    expect(calc.needsRecharge(move('blastburn'))).toBe(true);
    expect(calc.needsRecharge(move('flamethrower'))).toBe(false);
    expect(calc.needsRecharge(move('solarbeam'))).toBe(false); // charge, not recharge
  });

  it('burn chips 1/16 of max HP (Gen 7+)', () => {
    const burned = mon(6, { maxHp: 320, status: { ...freshStatus(), major: 'brn' } });
    expect(status.residual(burned).damage).toBe(20); // 320 / 16
  });

  it('poison still chips 1/8 of max HP', () => {
    const poisoned = mon(6, { maxHp: 320, status: { ...freshStatus(), major: 'psn' } });
    expect(status.residual(poisoned).damage).toBe(40); // 320 / 8
  });

  // Both of a defender's types must count - a resisted primary type must not
  // hide an immune secondary type, and vice versa.
  describe('injected rng', () => {
    const always = (v: number) => () => v;

    it('damageRoll spans 85-100 %', () => {
      expect(damageRoll(always(0))).toBe(0.85);
      expect(damageRoll(always(0.9999))).toBe(1);
    });

    it('rollHit uses the given rng', () => {
      const hydroPump = move('hydropump'); // 80 % accuracy
      expect(calc.rollHit(hydroPump, mon(9), mon(6), always(0))).toBe(true);
      expect(calc.rollHit(hydroPump, mon(9), mon(6), always(0.95))).toBe(false);
    });

    it('sleep length comes from the given rng', () => {
      expect(status.applyInfliction(mon(6), 'slp', always(0)).sleepTurns).toBe(2);
      expect(status.applyInfliction(mon(6), 'slp', always(0.99)).sleepTurns).toBe(4);
    });

    it('the same seed replays the same damage rolls', () => {
      const roll = (seed: string) => {
        const rng = seededRng(seed);
        return [0, 1, 2, 3].map(() =>
          calc.calculateDamage(mon(6), mon(3), move('flamethrower'), {}, damageRoll(rng)),
        );
      };
      expect(roll('abc')).toEqual(roll('abc'));
    });
  });

  describe('dual-type effectiveness', () => {
    it('Electric is useless against Steelix (Steel / Ground)', () => {
      expect(calc.effectiveness(move('thunderbolt'), mon(208))).toBe(0);
      expect(calc.calculateDamage(mon(25), mon(208), move('thunderbolt'))).toBe(0);
    });
    it('Electric is 4x against Gyarados (Water / Flying)', () => {
      expect(calc.effectiveness(move('thunderbolt'), mon(130))).toBe(4);
    });
    it('Electric is 0.5x against Magneton (Electric / Steel)', () => {
      expect(calc.effectiveness(move('thunderbolt'), mon(82))).toBe(0.5);
    });
    it('Ground is 2x against Steelix (Steel weak, Ground neutral)', () => {
      expect(calc.effectiveness(move('earthquake'), mon(208))).toBe(2);
    });
    it('Dragon is useless against a Fairy (Gen 6 immunity)', () => {
      expect(calc.effectiveness(move('dragonclaw'), mon(700))).toBe(0); // Sylveon
    });
  });

  it('spread moves deal 0.75× and Helping Hand boosts power by 1.5×', () => {
    const atk = mon(9); // Blastoise
    const def = mon(6); // Charizard
    const surf = move('surf');
    const base = calc.calculateDamage(atk, def, surf, {}, 1);
    expect(calc.calculateDamage(atk, def, surf, { spread: true }, 1) / base).toBeCloseTo(0.75, 1);
    expect(calc.calculateDamage(atk, def, surf, { helpingHand: true }, 1) / base).toBeCloseTo(
      1.5,
      1,
    );
  });
});
