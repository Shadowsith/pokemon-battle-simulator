import { TestBed } from '@angular/core/testing';
import { ActivatedRoute } from '@angular/router';
import {
  provideTranslateLoader,
  provideTranslateService,
  TranslateNoOpLoader,
} from '@ngx-translate/core';
import { HeadlessPresenter } from '../../../core/battle/engine/presenter';
import { MOVE_LIBRARY, Move } from '../../../core/models/move.model';
import { BattlePokemon, freshBoosts, freshStatus } from '../../../core/models/pokemon.model';
import { BattleStateService } from './battle-state.service';
import { BATTLE_PRESENTER } from './dom-presenter.service';
import { MoveResolverService } from './move-resolver.service';

const move = (id: string): Move => MOVE_LIBRARY.find((m) => m.showdownId === id)!;

function mon(dexId: number, types: string[]): BattlePokemon {
  return {
    dexId,
    name: `#${dexId}`,
    maxHp: 300,
    currentHp: 300,
    types,
    status: freshStatus(),
    boosts: freshBoosts(),
  };
}

/** The move resolver runs on the presenter port alone: no battle page, no DOM. */
describe('MoveResolverService (headless presenter)', () => {
  let state: BattleStateService;
  let resolver: MoveResolverService;
  let presenter: HeadlessPresenter;

  beforeEach(() => {
    presenter = new HeadlessPresenter();
    TestBed.configureTestingModule({
      providers: [
        provideTranslateService({ loader: provideTranslateLoader(TranslateNoOpLoader) }),
        { provide: ActivatedRoute, useValue: { snapshot: { data: {} } } },
        { provide: BATTLE_PRESENTER, useValue: presenter },
        BattleStateService,
        MoveResolverService,
      ],
    });
    state = TestBed.inject(BattleStateService);
    resolver = TestBed.inject(MoveResolverService);
    state.format.set('singles');
    state.playerTeam.set([mon(6, ['fire', 'flying'])]);
    state.activePlayer.set([0]);
    state.opponentTeam.set([mon(3, ['grass', 'poison'])]);
    state.activeOpponent.set([0]);
    state.reseed('headless');
  });

  it('a damaging move lowers HP and leaves a log line, without touching the DOM', async () => {
    spyOn(presenter, 'playMove').and.callThrough();
    await resolver.performMove(move('flamethrower'), { side: 'player', pos: 0 }, { side: 'opponent', pos: 0 });
    expect(presenter.playMove).toHaveBeenCalled();
    expect(state.opponentTeam()[0].currentHp).toBeLessThan(300);
    expect(state.log()).not.toBeNull();
  });

  it('Substitute puts the doll up through the presenter callback', async () => {
    await resolver.performMove(move('substitute'), { side: 'player', pos: 0 }, null);
    expect(state.substituteOf({ side: 'player', pos: 0 })).toBe(75); // a quarter of max HP
    expect(state.playerTeam()[0].currentHp).toBe(225);
  });

  it('the same seed gives the same result', async () => {
    const run = async () => {
      state.opponentTeam.set([mon(3, ['grass', 'poison'])]);
      state.reseed('replay');
      await resolver.performMove(move('flamethrower'), { side: 'player', pos: 0 }, { side: 'opponent', pos: 0 });
      return state.opponentTeam()[0].currentHp;
    };
    expect(await run()).toBe(await run());
  });
});
