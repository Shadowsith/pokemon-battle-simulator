import { TestBed } from '@angular/core/testing';
import { TeamPokemon } from '../models/team.model';
import { buildExportFile } from '../models/team-transfer.model';
import { defaultAbility } from '../models/ability.model';
import { TeamService } from './team.service';

const mon = (num: number, id: string): TeamPokemon => ({
  speciesNum: num,
  speciesId: id,
  name: id,
  types: ['Normal'],
  moves: ['tackle']
});

describe('TeamService random teams', () => {
  let svc: TeamService;

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({});
    svc = TestBed.inject(TeamService);
  });

  it('becomes active when no team is active, and does not steal an active team', () => {
    const a = svc.createRandomTeam([mon(1, 'bulbasaur')]);
    expect(svc.activeTeamId()).toBe(a);
    expect(svc.activeIsRandom()).toBeTrue();
    expect(svc.team(a)?.name).toBe('Zufallsteam');
    const b = svc.createRandomTeam([mon(4, 'charmander')]);
    expect(svc.activeTeamId()).toBe(a);
    expect(svc.team(b)?.name).not.toBe('Zufallsteam');
    expect(svc.isRandom(b)).toBeTrue();
  });

  it('keeps the flag after a reload from localStorage', () => {
    const id = svc.createRandomTeam([mon(1, 'bulbasaur')]);
    const fresh = new TeamService();
    expect(fresh.isRandom(id)).toBeTrue();
    expect(fresh.activeIsRandom()).toBeTrue();
  });

  it('rerollTeam replaces the Pokemon and keeps the flag', () => {
    const id = svc.createRandomTeam([mon(1, 'bulbasaur')]);
    svc.rerollTeam(id, [mon(7, 'squirtle')]);
    expect(svc.team(id)?.pokemon[0].speciesId).toBe('squirtle');
    expect(svc.isRandom(id)).toBeTrue();
  });

  const edits: [string, (id: string) => void][] = [
    ['removePokemon', (id) => svc.removePokemon(id, 0)],
    ['reorderPokemon', (id) => svc.reorderPokemon(id, 0, 1)],
    ['setMove', (id) => svc.setMove(id, 0, 1, 'growl')],
    ['setItem', (id) => svc.setItem(id, 0, null)],
    ['setNature', (id) => svc.setNature(id, 0, null)],
    ['setAbility', (id) => svc.setAbility(id, 0, null)],
    ['addPokemon', (id) =>
      svc.addPokemon(id, { num: 25, id: 'pikachu', name: 'Pikachu', types: ['Electric'] })],
    ['clearTeam', (id) => svc.clearTeam(id)]
  ];
  for (const [name, edit] of edits) {
    it(`${name} clears the flag`, () => {
      const id = svc.createRandomTeam([mon(1, 'bulbasaur'), mon(4, 'charmander')]);
      edit(id);
      expect(svc.isRandom(id)).toBeFalse();
      expect(new TeamService().isRandom(id)).toBeFalse();
    });
  }

  it('duplicate is an ordinary team', () => {
    const id = svc.createRandomTeam([mon(1, 'bulbasaur')]);
    const copy = svc.duplicateTeam(id);
    expect(svc.isRandom(copy)).toBeFalse();
    expect(svc.isRandom(id)).toBeTrue();
  });

  it('replace-import clears the flag', () => {
    const id = svc.createRandomTeam([mon(1, 'bulbasaur')]);
    svc.importTeams([{ team: { name: 'X', pokemon: [mon(4, 'charmander')] }, mode: 'replace', replaceId: id }]);
    expect(svc.isRandom(id)).toBeFalse();
  });

  it('export strips the flag', () => {
    svc.createRandomTeam([mon(1, 'bulbasaur')]);
    expect(JSON.stringify(buildExportFile(svc.teams()))).not.toContain('random');
  });
});

describe('TeamService defaults and empty teams', () => {
  let svc: TeamService;
  const pika = { num: 25, id: 'pikachu', name: 'Pikachu', types: ['Electric'] };

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({});
    svc = TestBed.inject(TeamService);
  });

  it('addPokemon stores nature and slot-1 ability', () => {
    const id = svc.createTeam();
    svc.addPokemon(id, pika);
    const p = svc.team(id)!.pokemon[0];
    expect(p.nature).toBe('serious');
    expect(p.ability).toBe(defaultAbility('pikachu') as string);
    expect(p.ability).toBeTruthy();
  });

  it('setNature / setAbility with null fall back to the defaults', () => {
    const id = svc.createTeam();
    svc.addPokemon(id, pika);
    svc.setNature(id, 0, 'timid');
    expect(svc.team(id)!.pokemon[0].nature).toBe('timid');
    svc.setNature(id, 0, null);
    expect(svc.team(id)!.pokemon[0].nature).toBe('serious');
    svc.setAbility(id, 0, null);
    expect(svc.team(id)!.pokemon[0].ability).toBe(defaultAbility('pikachu') as string);
  });

  it('load drops empty teams, fills defaults and keeps the random flag', () => {
    localStorage.setItem(
      'pbs.teams',
      JSON.stringify([
        { id: 'e', name: 'Leer', pokemon: [] },
        { id: 'r', name: 'Zufallsteam', random: true, pokemon: [mon(25, 'pikachu')] }
      ])
    );
    localStorage.setItem('pbs.activeTeamId', 'e');
    const fresh = new TeamService();
    expect(fresh.teams().length).toBe(1);
    expect(fresh.team('e')).toBeNull();
    expect(fresh.activeTeamId()).toBe('r');
    expect(fresh.isRandom('r')).toBeTrue();
    expect(fresh.team('r')!.pokemon[0].nature).toBe('serious');
    expect(fresh.team('r')!.pokemon[0].ability).toBeTruthy();
    expect(JSON.parse(localStorage.getItem('pbs.teams')!).length).toBe(1);
  });

  it('a repairing load keeps the stored active team', () => {
    localStorage.setItem(
      'pbs.teams',
      JSON.stringify([
        { id: 'a', name: 'A', pokemon: [mon(25, 'pikachu')] },
        { id: 'b', name: 'B', pokemon: [mon(25, 'pikachu')] }
      ])
    );
    localStorage.setItem('pbs.activeTeamId', 'b');
    const fresh = new TeamService();
    expect(fresh.activeTeamId()).toBe('b');
    expect(localStorage.getItem('pbs.activeTeamId')).toBe('b');
    expect(new TeamService().activeTeamId()).toBe('b');
  });

  it('importTeams skips empty teams', () => {
    const n = svc.importTeams([
      { team: { name: 'Leer', pokemon: [] }, mode: 'new' },
      { team: { name: 'Voll', pokemon: [mon(25, 'pikachu')] }, mode: 'new' }
    ]);
    expect(n).toBe(1);
    expect(svc.teams().length).toBe(1);
    expect(svc.teams()[0].pokemon[0].nature).toBe('serious');
  });

  it('discardIfEmpty deletes only existing empty teams', () => {
    const empty = svc.createTeam();
    const full = svc.createTeam();
    svc.addPokemon(full, pika);
    expect(svc.discardIfEmpty(full)).toBeFalse();
    expect(svc.discardIfEmpty('nope')).toBeFalse();
    expect(svc.discardIfEmpty(empty)).toBeTrue();
    expect(svc.team(empty)).toBeNull();
    expect(svc.activeTeamId()).toBe(full);
  });

  it('duplicateTeam of an empty team returns an empty id', () => {
    const id = svc.createTeam();
    expect(svc.duplicateTeam(id)).toBe('');
    expect(svc.teams().length).toBe(1);
  });
});
