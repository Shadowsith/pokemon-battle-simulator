import { freshBoosts, freshStatus } from '../../models/pokemon.model';
import { DamageCalcService } from '../../services/damage-calc.service';
import { BattleEvent, EngineConfig, SeatAssignment, ViewPatch } from './events';
import { BattleState } from './battle-state';
import {
  filterEventFor,
  filterViewFor,
  startConfigForSeat,
  viewerSideOf,
} from './reveal-filter';

const calc = new DamageCalcService();

function mon(item?: string | null, ability?: string, revealed?: Partial<{ item: boolean; ability: boolean }>) {
  return {
    dexId: 6,
    name: 'Glurak',
    maxHp: 300,
    currentHp: 300,
    types: ['Fire', 'Flying'],
    status: freshStatus(),
    boosts: freshBoosts(),
    ...(item !== undefined ? { item } : {}),
    ...(revealed?.item !== undefined ? { itemRevealed: revealed.item } : {}),
    ...(ability !== undefined ? { ability } : {}),
    ...(revealed?.ability !== undefined ? { abilityRevealed: revealed.ability } : {}),
  };
}

const seats = (sides: ('player' | 'opponent')[]): SeatAssignment[] =>
  sides.map((side, seat) => ({ seat, side, pos: null, name: `S${seat}`, avatarId: 'red', npc: false }));

const config = (teams: EngineConfig['teams'], sideOverrides: Partial<Record<number, 'player' | 'opponent'>> = {}): EngineConfig => ({
  sessionId: 's',
  mode: 'pvp-1v1',
  format: 'singles',
  seed: 'seed',
  seats: seats([sideOverrides[0] ?? 'player', sideOverrides[1] ?? 'opponent']),
  teams,
});

describe('reveal-filter (per-viewer view filtering)', () => {
  describe('viewerSideOf', () => {
    it('maps a seat to the engine side it plays; an unknown seat is a spectator', () => {
      const list = seats(['player', 'opponent']);
      expect(viewerSideOf(list, 0)).toBe('player');
      expect(viewerSideOf(list, 1)).toBe('opponent');
      expect(viewerSideOf(list, 7)).toBe('spectator');
      expect(viewerSideOf(list, null)).toBe('spectator');
    });
  });

  describe('filterViewFor (views and patches)', () => {
    it('hides the foe item until it is revealed, then lets it through (Leftovers heal, Knock Off)', () => {
      const patch: ViewPatch = { opponentTeam: [mon('leftovers')] };
      expect(filterViewFor('player', patch).opponentTeam![0].item).toBeNull();

      const revealed: ViewPatch = { opponentTeam: [mon('leftovers', undefined, { item: true })] };
      expect(filterViewFor('player', revealed).opponentTeam![0].item).toBe('leftovers');

      // Knock Off empties the item and marks it revealed: nothing left to hide.
      const knocked: ViewPatch = { opponentTeam: [mon(null, undefined, { item: true })] };
      expect(filterViewFor('player', knocked).opponentTeam![0].item).toBeNull();
    });

    it('hides the foe ability until it is revealed, and hides both on the bench the same way', () => {
      const patch: ViewPatch = { opponentTeam: [mon('leftovers', 'blaze'), mon(null, 'intimidate')] };
      const foe = filterViewFor('player', patch).opponentTeam!;
      expect(foe[0].item).toBeNull();
      expect(foe[0].ability).toBeUndefined();
      expect(foe[1].ability).toBeUndefined();

      const revealed: ViewPatch = {
        opponentTeam: [mon('leftovers', 'blaze', { item: true, ability: true }), mon(null, 'intimidate', { ability: true })],
      };
      const shown = filterViewFor('player', revealed).opponentTeam!;
      expect(shown[0].item).toBe('leftovers');
      expect(shown[0].ability).toBe('blaze');
      expect(shown[1].ability).toBe('intimidate');
    });

    it('keeps the viewer own side complete and does not mutate the input', () => {
      const patch: ViewPatch = { playerTeam: [mon('leftovers', 'blaze')], opponentTeam: [mon('leftovers', 'blaze')] };
      const before = JSON.stringify(patch);
      const out = filterViewFor('player', patch);
      expect(out.playerTeam![0].item).toBe('leftovers');
      expect(out.playerTeam![0].ability).toBe('blaze');
      expect(out.opponentTeam![0].item).toBeNull();
      expect(JSON.stringify(patch)).toBe(before);
    });

    it('a guest on the opponent side sees the engine player side filtered (its own stays whole)', () => {
      const patch: ViewPatch = { playerTeam: [mon('choiceband')], opponentTeam: [mon('leftovers')] };
      const out = filterViewFor('opponent', patch);
      expect(out.playerTeam![0].item).toBeNull();
      expect(out.opponentTeam![0].item).toBe('leftovers');
    });

    it('a spectator sees both sides filtered to revealed information', () => {
      const patch: ViewPatch = {
        playerTeam: [mon('choiceband', 'blaze', { ability: true })],
        opponentTeam: [mon('leftovers')],
      };
      const out = filterViewFor('spectator', patch);
      expect(out.playerTeam![0].item).toBeNull();
      expect(out.playerTeam![0].ability).toBe('blaze');
      expect(out.opponentTeam![0].item).toBeNull();
    });

    it('leaves patches without parties untouched', () => {
      const patch: ViewPatch = { weather: { kind: 'rain', turns: 5 } };
      expect(filterViewFor('player', patch)).toBe(patch);
    });
  });

  describe('filterEventFor', () => {
    it('filters the patch and the swap of an event, and keeps the call', () => {
      const event: BattleEvent = {
        seq: 3,
        call: { m: 'playMove', move: 'flamethrower', user: 'o0', target: 'p0' },
        patch: { playerTeam: [mon('leftovers')], opponentTeam: [mon('blacksludge')] },
        swap: { opponentTeam: [mon('blacksludge')] },
      };
      const out = filterEventFor('player', event);
      expect(out.call).toEqual(event.call);
      expect(out.patch!.playerTeam![0].item).toBe('leftovers'); // own side complete
      expect(out.patch!.opponentTeam![0].item).toBeNull(); // the foe's item hidden
      expect(out.swap!.opponentTeam![0].item).toBeNull();
      expect(event.patch!.opponentTeam![0].item).toBe('blacksludge'); // input untouched
    });

    it('returns an event without patches as-is', () => {
      const event: BattleEvent = { seq: 1, call: { m: 'wait', ms: 10 } };
      expect(filterEventFor('opponent', event)).toBe(event);
    });
  });

  describe('startConfigForSeat', () => {
    const hostTeam = [
      { speciesNum: 6, speciesId: 'charizard', name: 'Glurak', types: ['Fire', 'Flying'], moves: ['flamethrower'], item: 'leftovers', nature: 'timid' as const, ability: 'blaze' as const },
    ];
    const guestTeam = [
      { speciesNum: 3, speciesId: 'venusaur', name: 'Bisasam', types: ['Grass', 'Poison'], moves: ['sludgebomb'], item: 'blacksludge', nature: 'bold' as const, ability: 'overgrow' as const },
    ];

    it('a guest receives the foe team without moves, item, ability or nature; its own whole', () => {
      const cfg = config({ 0: hostTeam, 1: guestTeam });
      const forGuest = startConfigForSeat(cfg, 1);
      expect(forGuest.teams[1]).toEqual(guestTeam);
      expect(forGuest.teams[0]).toEqual([
        { speciesNum: 6, speciesId: 'charizard', name: 'Glurak', types: ['Fire', 'Flying'], moves: [], item: null },
      ]);
      // The host's config is not mutated: it keeps everything for its own screen.
      expect(cfg.teams[0]).toEqual(hostTeam);
    });

    it('the host seat would also see its foe filtered (it never travels; it renders the real state)', () => {
      const cfg = config({ 0: hostTeam, 1: guestTeam });
      const forHost = startConfigForSeat(cfg, 0);
      expect(forHost.teams[0]).toEqual(hostTeam);
      expect(forHost.teams[1]).toEqual([
        { speciesNum: 3, speciesId: 'venusaur', name: 'Bisasam', types: ['Grass', 'Poison'], moves: [], item: null },
      ]);
      expect(cfg.teams[1]).toEqual(guestTeam);
    });

    it('coop: seats on the same side see each other whole; the NPC is filtered for every seat', () => {
      const coop: EngineConfig = {
        ...config({ 0: hostTeam, 1: guestTeam }, { 0: 'player', 1: 'player' }),
        mode: 'coop',
        seats: seats(['player', 'player']).map((s, i) => ({ ...s, pos: i === 0 ? 0 : 1 })),
        npc: { avatarId: 'brock', team: [{ speciesNum: 74, name: 'Kleinstein', types: ['Rock'], moves: ['tackle'], item: 'sitrusberry', nature: 'adamant' as const }] },
      };
      for (const seat of [0, 1]) {
        const out = startConfigForSeat(coop, seat);
        expect(out.teams[0]).toEqual(hostTeam);
        expect(out.teams[1]).toEqual(guestTeam);
        expect(out.npc!.team).toEqual([{ speciesNum: 74, name: 'Kleinstein', types: ['Rock'], moves: [], item: null }]);
      }
    });

    it('an unknown seat (spectator) gets every team filtered', () => {
      const cfg = config({ 0: hostTeam, 1: guestTeam });
      const out = startConfigForSeat(cfg, 9);
      expect(out.teams[0].every((m) => m.moves.length === 0 && m.item === null)).toBeTrue();
      expect(out.teams[1].every((m) => m.moves.length === 0 && m.item === null)).toBeTrue();
    });
  });

  describe('BattleState move reveal tracking', () => {
    it('a move becomes revealed when its holder uses it, and resets with the battle', () => {
      const s = new BattleState(calc);
      s.playerTeam.set([mon()]);
      s.activePlayer.set([0]);
      expect(s.isMoveRevealed('player', 0, 'flamethrower')).toBeFalse();
      s.revealMove({ side: 'player', pos: 0 }, 'flamethrower');
      expect(s.isMoveRevealed('player', 0, 'flamethrower')).toBeTrue();
      expect(s.isMoveRevealed('player', 0, 'airslash')).toBeFalse();
      s.resetVolatiles();
      expect(s.isMoveRevealed('player', 0, 'flamethrower')).toBeFalse();
    });
  });
});
