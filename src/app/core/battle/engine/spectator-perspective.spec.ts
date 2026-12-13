import { L } from '../log-line';
import { SpectatorPerspective } from './spectator-perspective';

/**
 * A spectator reads the battle from one seat without being its player: the
 * watched trainer's own lines ("Du…", "Dein…") are told in third person
 * with their name, on both sides of the mirroring.
 */
describe('SpectatorPerspective', () => {
  const names = { list: [{ species: 6 }, { species: 9 }] };
  const item = { item: 'potion' };

  it('tells the watched host seat in third person, not in second', () => {
    const watching = new SpectatorPerspective('player', () => 'Gast', null, () => 'Host');
    expect(watching.line(L('battle.log.goPlayer', { names }))).toEqual(
      L('battle.log.sendOutNpc', { npc: 'Host', names }),
    );
    expect(watching.line(L('battle.log.goAlone', { name: { species: 6 } }))).toEqual(
      L('battle.log.sendOutNpc', { npc: 'Host', names: { species: 6 } }),
    );
    expect(watching.line(L('battle.log.forfeit'))).toEqual(L('battle.log.forfeitOther', { npc: 'Host' }));
    expect(watching.line(L('battle.log.teamFainted'))).toEqual(L('battle.log.npcFainted', { npc: 'Host' }));
    expect(watching.line(L('battle.log.teamPlayer'))).toEqual(L('battle.log.spectator.teamOf', { name: 'Host' }));
    expect(watching.line(L('battle.log.bag.useSelf', { item }))).toEqual(
      L('battle.log.bag.useNpc', { npc: 'Host', item }),
    );
    // The other side's lines already name their trainer.
    expect(watching.line(L('battle.log.sendOutNpc', { npc: 'Gast', names }))).toEqual(
      L('battle.log.sendOutNpc', { npc: 'Gast', names }),
    );
    expect(watching.line(L('battle.log.forfeitOther', { npc: 'Gast' }))).toEqual(
      L('battle.log.forfeitOther', { npc: 'Gast' }),
    );
    // A nested line follows: the host's team is the watched trainer's team.
    expect(watching.line(L('battle.log.lockedUse', { name: { species: 3 }, reason: L('battle.log.teamPlayer') }))).toEqual(
      L('battle.log.lockedUse', { name: { species: 3 }, reason: L('battle.log.spectator.teamOf', { name: 'Host' }) }),
    );
  });

  it('mirrors to the watched guest seat, then tells it in third person', () => {
    const watching = new SpectatorPerspective('opponent', () => 'Host', null, () => 'Gast');
    // The host's own lines mirror to third person with the host's name.
    expect(watching.line(L('battle.log.goPlayer', { names }))).toEqual(
      L('battle.log.sendOutNpc', { npc: 'Host', names }),
    );
    expect(watching.line(L('battle.log.forfeit'))).toEqual(L('battle.log.forfeitOther', { npc: 'Host' }));
    expect(watching.line(L('battle.log.teamFainted'))).toEqual(L('battle.log.npcFainted', { npc: 'Host' }));
    expect(watching.line(L('battle.log.bag.useSelf', { item }))).toEqual(
      L('battle.log.bag.useNpc', { npc: 'Host', item }),
    );
    // The guest's lines mirror into the watched seat and name the guest.
    expect(watching.line(L('battle.log.sendOutNpc', { npc: 'Gast', names }))).toEqual(
      L('battle.log.sendOutNpc', { npc: 'Gast', names }),
    );
    expect(watching.line(L('battle.log.forfeitOther', { npc: 'Gast' }))).toEqual(
      L('battle.log.forfeitOther', { npc: 'Gast' }),
    );
    expect(watching.line(L('battle.log.npcFainted', { npc: 'Gast' }))).toEqual(
      L('battle.log.npcFainted', { npc: 'Gast' }),
    );
    expect(watching.line(L('battle.log.teamOpponent'))).toEqual(L('battle.log.spectator.teamOf', { name: 'Gast' }));
    expect(watching.line(L('battle.log.bag.useNpc', { npc: 'Gast', item }))).toEqual(
      L('battle.log.bag.useNpc', { npc: 'Gast', item }),
    );
    // A nested line mirrors once, not twice: the host's team stays the opposing one.
    expect(watching.line(L('battle.log.lockedUse', { name: { species: 3 }, reason: L('battle.log.teamPlayer') }))).toEqual(
      L('battle.log.lockedUse', { name: { species: 3 }, reason: L('battle.log.teamOpponent') }),
    );
  });

  it('tells joined lines part by part', () => {
    const watching = new SpectatorPerspective('player', () => 'Gast', null, () => 'Host');
    expect(watching.line({ join: [L('battle.log.forfeit'), L('battle.log.crit')] })).toEqual({
      join: [L('battle.log.forfeitOther', { npc: 'Host' }), L('battle.log.crit')],
    });
  });

  it('keeps the partner lines third person for a coop side', () => {
    // The engine writes the watched side's forfeit as the partner's (base
    // semantics); the spectator never reads a second-person line either way.
    const watching = new SpectatorPerspective('player', () => 'Gegner', () => 'Partner', () => 'Host');
    expect(watching.line(L('battle.log.forfeit'))).toEqual(L('battle.log.forfeitOther', { npc: 'Partner' }));
    // Even a partner-rewritten line that would read "Du" is told in third person.
    expect(watching.line(L('battle.log.forfeitOther', { npc: 'Gegner' }))).toEqual(
      L('battle.log.forfeitOther', { npc: 'Host' }),
    );
  });

  it('mirrors the outcome to the watched side and names the winner', () => {
    const watching = new SpectatorPerspective('opponent', () => 'Host', null, () => 'Gast');
    expect(watching.view({ outcome: 'win' })).toEqual({ outcome: 'loss' });
    expect(watching.result('win')).toEqual(L('battle.result.spectator', { name: 'Gast' }));
    expect(watching.result('loss')).toEqual(L('battle.result.spectator', { name: 'Host' }));
    expect(watching.result(null)).toBeNull();
    const hostSide = new SpectatorPerspective('player', () => 'Gast', null, () => 'Host');
    expect(hostSide.result('win')).toEqual(L('battle.result.spectator', { name: 'Host' }));
  });
});
