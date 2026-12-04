import { MASTERS_EIGHT_REGION, mastersEightRegion } from './masters-eight.model';
import { MOVE_LIBRARY } from '../move.model';
import { heldItem } from '../item.model';

describe('masters-eight.model', () => {
  const region = mastersEightRegion('masters')!;

  it('is the single available region of the mode', () => {
    expect(MASTERS_EIGHT_REGION.available).toBe(true);
    expect(MASTERS_EIGHT_REGION.members.length).toBe(8);
    expect(mastersEightRegion('kanto')).toBeUndefined();
  });

  it('fights the eight Masters in knockout order, Rot as the final champion', () => {
    expect(region.members.map((m) => m.name)).toEqual([
      'Alain', 'Siegfried', 'Lilia', 'Troy', 'Diantha', 'Cynthia', 'Delion', 'Rot'
    ]);
    expect(region.members.map((m) => m.trainerId)).toEqual([
      'alain', 'lance-masters', 'iris-masters', 'steven-masters',
      'diantha-masters', 'cynthia-masters', 'leon-masters', 'red-masters'
    ]);
    expect(region.members[7].name).withContext('Rot fights last').toBe('Rot');
  });

  it('gives every Master a unique rank 1–8 and a home generation for the music', () => {
    expect(region.members.map((m) => m.rank).sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(region.members.every((m) => m.gen >= 1 && m.gen <= 6)).toBe(true);
    expect(region.members.map((m) => m.gen)).toEqual([6, 2, 5, 3, 6, 4, 6, 1]);
  });

  it('gives every Master six Pokémon with four known, resolvable moves and a held item', () => {
    const known = new Set(MOVE_LIBRARY.map((m) => m.showdownId));
    for (const member of region.members) {
      expect(member.team.length).withContext(member.name).toBe(6);
      for (const mon of member.team) {
        expect(mon.moves.length).withContext(`${member.name} ${mon.name}`).toBe(4);
        expect(mon.moves.filter((id) => !known.has(id)))
          .withContext(`${member.name} ${mon.name}`)
          .toEqual([]);
        expect(heldItem(mon.item)).withContext(`${member.name} ${mon.name} ${mon.item}`).toBeDefined();
        expect(mon.types.length).toBeGreaterThan(0);
      }
    }
  });

  it('keeps the three anime quarterfinal Pokémon as valid team indices', () => {
    for (const member of region.members) {
      const q = member.quarterTeam;
      expect(q.length).withContext(member.name).toBe(3);
      expect(new Set(q).size).withContext(`${member.name}: distinct quarterfinal slots`).toBe(3);
      for (const i of q) {
        expect(i).withContext(`${member.name} quarterTeam index`).toBeGreaterThanOrEqual(0);
        expect(i).withContext(`${member.name} quarterTeam index`).toBeLessThan(member.team.length);
      }
      expect(member.team[q[0]].name).withContext(`${member.name} quarterfinal lead`).toBeTruthy();
    }
  });

  it('replaces the seven Gen 8 species with annotated Gen 6 stand-ins', () => {
    const standIns = region.members
      .flatMap((m) => m.team.map((mon) => ({ member: m, mon })))
      .filter((e) => 'animeNote' in e.mon && e.mon.animeNote);
    expect(standIns.length).toBe(7);
    expect(standIns.every((e) => e.mon.speciesNum <= 721)).toBe(true);
    expect(standIns.map((e) => `${e.member.name}:${e.mon.name}`).join()).toContain('Delion:Gewaldro');
    expect(standIns.map((e) => `${e.member.name}:${e.mon.name}`).join()).toContain('Rot:Impergator');
  });

  it('locks the rosters: leads and aces per Master', () => {
    const leads = region.members.map((m) => m.team[0].speciesId);
    expect(leads).toEqual([
      'chesnaught', 'dragonite', 'excadrill', 'metagross',
      'hawlucha', 'garchomp', 'charizard', 'pikachu'
    ]);
    const aces = region.members.map((m) => m.team[m.team.length - 1].speciesId);
    expect(aces).toEqual([
      'weavile', 'kingdra', 'lapras', 'claydol',
      'gardevoir', 'milotic', 'greninja', 'feraligatr'
    ]);
  });
});
