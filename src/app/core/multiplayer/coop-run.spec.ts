import { CoopRun, coopRunRegions } from './coop-run';

const carry = { status: [{ major: 'par' as const, toxicTurns: 0, sleepTurns: 0 }], pp: { '0:tackle': 3 } };

describe('CoopRun', () => {
  it('lists only playable regions per challenge', () => {
    for (const challenge of ['elite-four', 'gyms'] as const) {
      const regions = coopRunRegions(challenge);
      expect(regions.length).toBeGreaterThan(0);
      expect(regions.every((r) => r.available && r.members.length > 0)).toBeTrue();
    }
  });

  it('starts with the first trainer as the NPC, on the challenge\'s scene, without carry', () => {
    const run = new CoopRun({ challenge: 'elite-four', regionId: 'kanto' });
    const first = run.next()!;
    const member = coopRunRegions('elite-four').find((r) => r.id === 'kanto')!.members[0];
    expect(first.npc?.avatarId).toBe(member.trainerId);
    expect(first.npc?.name).toBe(member.name);
    expect(first.npc?.team.length).toBe(member.team.length);
    expect(first.background?.scene).toBe('elite-four');
    expect(first.run).toEqual(jasmine.objectContaining({ challenge: 'elite-four', regionId: 'kanto', index: 0, carry: null }));
  });

  it('a win moves on with the carry (once per fight), a loss ends the run', () => {
    const run = new CoopRun({ challenge: 'gyms', regionId: 'kanto' });
    run.record(0, true, carry);
    run.record(0, true, null); // the same fight reported again changes nothing
    const second = run.next()!;
    expect(second.run?.index).toBe(1);
    expect(second.run?.carry).toEqual(carry);
    run.record(1, false, null);
    expect(run.status).toBe('lost');
    expect(run.next()).toBeNull();
  });

  it('beating the last trainer wins the run', () => {
    const run = new CoopRun({ challenge: 'elite-four', regionId: 'kanto' });
    const total = run.next()!.run!.total;
    for (let i = 0; i < total; i++) run.record(i, true, carry);
    expect(run.status).toBe('won');
    expect(run.next()).toBeNull();
  });

  it('refuses an unknown region', () => {
    expect(() => new CoopRun({ challenge: 'gyms', regionId: 'nowhere' })).toThrowError(/Region/);
  });
});
