import { TestBed } from '@angular/core/testing';
import { MastersEightRunService, RunCarry } from './masters-eight-run.service';
import { mastersEightRegion } from '../models/masters-eight/masters-eight.model';

import { DEFAULT_RUN_OPTIONS } from '../models/run-options.model';

const carry = (): RunCarry => ({ status: [{ major: 'brn', toxicTurns: 0, sleepTurns: 0 }], pp: { '0:surf': 3 } });

/** Options that keep spent PP (the specs assert the carried PP). */
const CARRY_PP = { ...DEFAULT_RUN_OPTIONS, refreshPp: false };

describe('MastersEightRunService', () => {
  let svc: MastersEightRunService;
  const memberCount = mastersEightRegion('masters')!.members.length;

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({});
    svc = TestBed.inject(MastersEightRunService);
  });

  it('starts the run against Alain, the first quarterfinal loser', () => {
    expect(svc.hasRun()).toBe(false);
    svc.start('masters');
    expect(svc.run()?.status).toBe('active');
    expect(svc.run()?.index).toBe(0);
    expect(svc.currentMember()?.name).toBe('Alain');
    expect(svc.run()?.regionId).toBe('masters');
  });

  it('ignores unknown region ids', () => {
    svc.start('kanto');
    expect(svc.hasRun()).toBe(false);
  });

  it('picks each member\u2019s home generation for the music, not the region\u2019s', () => {
    svc.start('masters');
    expect(svc.music()).toEqual({ theme: 'elite4', gen: 6 }); // Alain (Kalos)
    svc.recordOutcome(true, null);
    expect(svc.currentMember()?.name).toBe('Siegfried');
    expect(svc.music()).toEqual({ theme: 'elite4', gen: 2 }); // Siegfried (Kanto/Johto)
  });

  it('fights every Master in the Wyndon Stadium, night only for the final', () => {
    svc.start('masters');
    const members = mastersEightRegion('masters')!.members;
    for (let i = 0; i < members.length; i++) {
      const expected = i === members.length - 1 ? 'night' : 'day';
      expect(svc.backgroundFor(members[i])).withContext(members[i].name).toEqual({
        scene: 'arena',
        time: expected
      });
    }
  });

  it('advances through the knockout order and wins after Rot', () => {
    svc.start('masters', 'singles', CARRY_PP);
    expect(svc.currentMember()?.name).toBe('Alain');
    svc.recordOutcome(true, carry());
    expect(svc.run()?.index).toBe(1);
    expect(svc.run()?.carry).toEqual(carry());
    expect(svc.currentMember()?.name).toBe('Siegfried');
    for (let i = 1; i < memberCount; i++) svc.recordOutcome(true, null);
    expect(svc.run()?.status).toBe('won');
    expect(svc.currentMember()).toBeUndefined();
  });

  it('ends the run on a loss and records who beat you', () => {
    svc.start('masters');
    svc.recordOutcome(true, null); // beat Alain -> facing Siegfried
    svc.recordOutcome(false, null);
    expect(svc.run()?.status).toBe('lost');
    expect(svc.run()?.lostTo).toBe('Siegfried');
    expect(svc.run()?.carry).toBeNull();
  });

  it('stores a completion mark with the first full win that survives reset', () => {
    expect(svc.wonAt()).toBeNull();
    svc.start('masters');
    for (let i = 0; i < memberCount - 1; i++) svc.recordOutcome(true, null);
    expect(localStorage.getItem('pbs.mastersEight.won')).toBeNull();
    svc.recordOutcome(true, null); // beat Rot
    expect(svc.run()?.status).toBe('won');
    expect(svc.wonAt()).toBeTruthy();
    expect(localStorage.getItem('pbs.mastersEight.won')).toBe(svc.wonAt());

    svc.reset(); // a fresh run does not clear the completion mark
    expect(new MastersEightRunService().run()).toBeNull();
    expect(new MastersEightRunService().wonAt()).toBe(svc.wonAt());
  });

  it('keeps the win mark once set (no overwrite by later wins)', () => {
    localStorage.setItem('pbs.mastersEight.won', '2026-12-04T00:00:00.000Z');
    const seeded = new MastersEightRunService();
    expect(seeded.wonAt()).toBe('2026-12-04T00:00:00.000Z');
    seeded.start('masters');
    for (let i = 0; i < memberCount; i++) seeded.recordOutcome(true, null);
    expect(seeded.wonAt()).toBe('2026-12-04T00:00:00.000Z');
    expect(localStorage.getItem('pbs.mastersEight.won')).toBe('2026-12-04T00:00:00.000Z');
  });

  it('persists the run across reloads and rejects broken data', () => {
    svc.start('masters', 'doubles', CARRY_PP);
    svc.recordOutcome(true, carry());
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({});
    const reloaded = TestBed.inject(MastersEightRunService);
    expect(reloaded.run()?.index).toBe(1);
    expect(reloaded.run()?.format).toBe('doubles');
    expect(reloaded.run()?.carry?.pp['0:surf']).toBe(3);
    expect(reloaded.currentMember()?.name).toBe('Siegfried');

    localStorage.setItem('pbs.mastersEightRun', JSON.stringify({ status: 'active', regionId: 'hoenn' }));
    expect(new MastersEightRunService().run()).toBeNull();
    localStorage.setItem('pbs.mastersEightRun', JSON.stringify({ status: 'nope', regionId: 'masters' }));
    expect(new MastersEightRunService().run()).toBeNull();
  });

  it('hands one pending fight to the battle screen', () => {
    const m = mastersEightRegion('masters')!.members[0];
    svc.setPending(m);
    expect(svc.takePending()).toBe(m);
    expect(svc.takePending()).toBeNull();
  });
});
