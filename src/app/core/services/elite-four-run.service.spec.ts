import { TestBed } from '@angular/core/testing';
import { EliteFourRunService, RunCarry } from './elite-four-run.service';
import { ELITE_FOUR_REGIONS, eliteFourRegion } from '../models/elite-four.model';
import { MOVE_LIBRARY } from '../models/move.model';
import { DEFAULT_RUN_OPTIONS } from '../models/run-options.model';

/** Options that keep spent PP (the specs assert the carried PP). */
const CARRY_PP = { ...DEFAULT_RUN_OPTIONS, refreshPp: false };

const carry = (): RunCarry => ({ status: [{ major: 'brn', toxicTurns: 0, sleepTurns: 0 }], pp: { '0:surf': 3 } });

describe('EliteFourRunService', () => {
  let svc: EliteFourRunService;
  const kantoCount = eliteFourRegion('kanto')!.members.length;

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({});
    svc = TestBed.inject(EliteFourRunService);
  });

  it('starts a Kanto run at the first member', () => {
    expect(svc.hasRun()).toBe(false);
    svc.start('kanto');
    expect(svc.run()?.status).toBe('active');
    expect(svc.run()?.index).toBe(0);
    expect(svc.currentMember()?.name).toBe('Lorelei');
  });

  it('ignores an unknown region id', () => {
    svc.start('alola');
    expect(svc.hasRun()).toBe(false);
  });

  it('has all five regions wired with four full members each', () => {
    for (const id of ['kanto', 'johto', 'hoenn', 'sinnoh', 'einall']) {
      const r = eliteFourRegion(id)!;
      expect(r.available).toBe(true);
      expect(r.members.length).toBe(4);
      expect(r.members.every((m) => m.team.length >= 5 && m.team.length <= 6)).toBe(true);
      expect(r.members.flatMap((m) => m.team).every((p) => p.speciesNum > 0 && p.moves.length === 4)).toBe(true);
    }
  });

  it('wires Kalos (X / Y) with six Pokémon per member, the X / Y ace last', () => {
    const kalos = eliteFourRegion('kalos')!;
    expect(kalos.available).toBe(true);
    expect(kalos.members.map((m) => m.name)).toEqual(['Thymelot', 'Pachira', 'Dracena', 'Narcisse']);
    expect(kalos.members.every((m) => m.team.length === 6)).toBe(true);
    expect(kalos.members.flatMap((m) => m.team).every((p) => p.moves.length === 4)).toBe(true);
    expect(kalos.members.map((m) => m.team[5].speciesId)).toEqual(['aegislash', 'talonflame', 'noivern', 'barbaracle']);
    const species = kalos.members.flatMap((m) => m.team.map((p) => p.speciesId));
    expect(new Set(species).size).withContext('no species twice in the Kalos Top Four').toBe(species.length);
    svc.start('kalos');
    expect(svc.currentMember()?.name).toBe('Thymelot');
  });

  it('remembers the run format (singles by default) across reloads', () => {
    svc.start('kanto');
    expect(svc.run()?.format).toBe('singles');
    svc.start('kanto', 'doubles', CARRY_PP);
    expect(svc.run()?.format).toBe('doubles');
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({});
    expect(TestBed.inject(EliteFourRunService).run()?.format).toBe('doubles');
  });

  it('uses only moves the battle engine knows', () => {
    const known = new Set(MOVE_LIBRARY.map((m) => m.showdownId));
    const unknown = ELITE_FOUR_REGIONS.flatMap((r) =>
      r.members.flatMap((m) => m.team.flatMap((p) => p.moves.filter((id) => !known.has(id))))
    );
    expect(unknown).toEqual([]);
  });

  it('runs the Johto Top Four in canonical order', () => {
    const johto = eliteFourRegion('johto')!;
    expect(johto.available).toBe(true);
    expect(johto.members.map((m) => m.name)).toEqual(['Willi', 'Koga', 'Bruno', 'Melanie']);
    expect(johto.members.every((m) => m.team.length === 6)).toBe(true);

    svc.start('johto');
    expect(svc.currentMember()?.name).toBe('Willi');
    for (let i = 0; i < johto.members.length; i++) svc.recordOutcome(true, null);
    expect(svc.run()?.status).toBe('won');
  });

  it('advances on a win and stores the carry', () => {
    svc.start('kanto', 'singles', CARRY_PP);
    const c = carry();
    svc.recordOutcome(true, c);
    expect(svc.run()?.index).toBe(1);
    expect(svc.run()?.carry).toEqual(c);
    expect(svc.currentMember()?.name).toBe('Bruno');
  });

  it('marks the run won after the last member', () => {
    svc.start('kanto');
    for (let i = 0; i < kantoCount; i++) svc.recordOutcome(true, carry());
    expect(svc.run()?.status).toBe('won');
    expect(svc.currentMember()).toBeUndefined();
  });

  it('ends the run on a loss and records who beat you', () => {
    svc.start('kanto');
    svc.recordOutcome(true, carry()); // beat Lorelei -> facing Bruno
    svc.recordOutcome(false, null);
    expect(svc.run()?.status).toBe('lost');
    expect(svc.run()?.lostTo).toBe('Bruno');
    expect(svc.run()?.carry).toBeNull();
  });

  it('persists across service instances and clears on reset', () => {
    svc.start('kanto', 'singles', CARRY_PP);
    svc.recordOutcome(true, carry());

    const reloaded = new EliteFourRunService();
    expect(reloaded.run()?.index).toBe(1);
    expect(reloaded.run()?.carry?.pp['0:surf']).toBe(3);

    svc.reset();
    expect(new EliteFourRunService().run()).toBeNull();
  });

  it('hands one pending fight to the battle screen', () => {
    const m = eliteFourRegion('kanto')!.members[0];
    svc.setPending(m);
    expect(svc.takePending()).toBe(m);
    expect(svc.takePending()).toBeNull();
  });

  describe('champion fight', () => {
    const known = new Set(MOVE_LIBRARY.map((m) => m.showdownId));

    it('gives every region a champion pool of full, valid teams', () => {
      for (const r of ELITE_FOUR_REGIONS) {
        expect(r.champions?.length).toBeGreaterThan(0);
        for (const c of r.champions!) {
          expect(c.team.length).toBe(6);
          for (const p of c.team) {
            expect(p.moves.length).toBeGreaterThan(0);
            expect(p.moves.every((m) => known.has(m))).toBe(true);
          }
        }
      }
      expect(eliteFourRegion('kalos')!.champions!.map((c) => c.name)).toContain('Serena');
    });

    it('adds the champion as the last fight only when asked for', () => {
      svc.start('sinnoh');
      expect(svc.run()?.champion).toBeNull();
      expect(svc.runMembers().length).toBe(4);

      svc.start('sinnoh', 'singles', DEFAULT_RUN_OPTIONS, true);
      expect(svc.run()?.champion).toBe(0);
      expect(svc.runMembers().map((m) => m.name)).toEqual([
        ...eliteFourRegion('sinnoh')!.members.map((m) => m.name),
        'Cynthia',
      ]);
    });

    it('wins only after the champion and keeps the choice across a reload', () => {
      svc.start('kanto', 'singles', DEFAULT_RUN_OPTIONS, true);
      for (let i = 0; i < kantoCount; i++) svc.recordOutcome(true, null);
      expect(svc.run()?.status).toBe('active');
      expect(svc.currentMember()?.name).toBe('Blau');
      expect(TestBed.runInInjectionContext(() => new EliteFourRunService()).run()?.champion).toBe(0);
      svc.recordOutcome(true, null);
      expect(svc.run()?.status).toBe('won');
    });
  });
});
