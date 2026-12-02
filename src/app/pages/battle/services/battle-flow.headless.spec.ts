import { TestBed } from '@angular/core/testing';
import { ActivatedRoute } from '@angular/router';
import {
  provideTranslateLoader,
  provideTranslateService,
  TranslateNoOpLoader,
} from '@ngx-translate/core';
import { HeadlessPresenter } from '../../../core/battle/engine/presenter';
import { Command, CommandRequest, SideController } from '../../../core/battle/engine/controller';
import { MOVE_LIBRARY, Move } from '../../../core/models/move.model';
import { BattlePokemon, freshBoosts, freshStatus } from '../../../core/models/pokemon.model';
import { DamageCalcService } from '../../../core/services/damage-calc.service';
import { BattleFlowService } from './battle-flow.service';
import { BattleSetupService } from './battle-setup.service';
import { BattleStageService } from './battle-stage.service';
import { BattleStateService } from './battle-state.service';
import { BATTLE_PRESENTER } from './dom-presenter.service';
import { LocalController } from './local-controller.service';
import { MoveResolverService } from './move-resolver.service';
import { NpcController } from './npc-controller';

const moves = (...ids: string[]): Move[] => ids.map((id) => MOVE_LIBRARY.find((m) => m.showdownId === id)!);

function mon(dexId: number, types: string[], hp = 300): BattlePokemon {
  return { dexId, name: `#${dexId}`, maxHp: hp, currentHp: hp, types, status: freshStatus(), boosts: freshBoosts() };
}

/** Plays the player's side with the AI, so whole battles run without the menu. */
class AutoPlayer implements SideController {
  ai!: NpcController;
  chooseCommands(requests: CommandRequest[]): Promise<(Command | null)[]> {
    return this.ai.chooseCommands(requests);
  }
  chooseReplacement(_slot: unknown, options: number[]): Promise<number> {
    return Promise.resolve(options[0]);
  }
  chooseBatonTaker(_slot: unknown, options: number[]): Promise<number> {
    return Promise.resolve(options[0]);
  }
}

/** Whole battles through the flow's controller loop: no page, no menu, no DOM. */
describe('BattleFlowService (headless, AI on both sides)', () => {
  let state: BattleStateService;
  let flow: BattleFlowService;
  let player: AutoPlayer;

  beforeEach(() => {
    player = new AutoPlayer();
    TestBed.configureTestingModule({
      providers: [
        provideTranslateService({ loader: provideTranslateLoader(TranslateNoOpLoader) }),
        { provide: ActivatedRoute, useValue: { snapshot: { data: {} } } },
        { provide: BATTLE_PRESENTER, useValue: new HeadlessPresenter() },
        { provide: LocalController, useValue: player },
        BattleStateService,
        BattleStageService,
        BattleSetupService,
        MoveResolverService,
        BattleFlowService,
      ],
    });
    state = TestBed.inject(BattleStateService);
    flow = TestBed.inject(BattleFlowService);
    player.ai = new NpcController(state, TestBed.inject(DamageCalcService), 'player', async () => {});
    spyOn(state, 'movesFor').and.callFake((side) =>
      side === 'player' ? moves('flamethrower', 'airslash') : moves('vinewhip', 'sludgebomb'),
    );
  });

  async function fight(format: 'singles' | 'doubles', seed: string): Promise<void> {
    state.format.set(format);
    const n = format === 'doubles' ? 2 : 1;
    state.playerTeam.set([mon(6, ['fire', 'flying']), mon(6, ['fire', 'flying']), mon(6, ['fire', 'flying'])]);
    state.opponentTeam.set([mon(3, ['grass', 'poison']), mon(3, ['grass', 'poison']), mon(3, ['grass', 'poison'])]);
    state.activePlayer.set(n === 2 ? [0, 1] : [0]);
    state.activeOpponent.set(n === 2 ? [0, 1] : [0]);
    state.reseed(seed);
    state.phase.set('intro');
    await flow.beginFight();
  }

  it('a singles battle runs to a result, the NPC sending in replacements', async () => {
    await fight('singles', 'singles-1');
    expect(state.phase()).toBe('result');
    expect(state.outcome()).toBe('win'); // Fire / Flying beats Grass / Poison
    expect(state.opponentTeam().every((p) => p.currentHp <= 0)).toBeTrue();
  });

  it('a doubles battle runs to a result', async () => {
    await fight('doubles', 'doubles-1');
    expect(state.phase()).toBe('result');
    expect(state.outcome()).not.toBeNull();
  });

  it('the same seed replays the same battle', async () => {
    await fight('singles', 'replay');
    const first = state.playerTeam().map((p) => p.currentHp);
    await fight('singles', 'replay');
    expect(state.playerTeam().map((p) => p.currentHp)).toEqual(first);
  });

  it('an invalid command falls back to the AI instead of being played', async () => {
    const cheat = spyOn(player, 'chooseCommands').and.callFake(async (reqs) => {
      const cmds: (Command | null)[] = [];
      for (const r of reqs) cmds[r.slot.pos] = { kind: 'move', move: moves('hyperbeam')[0], target: null };
      return cmds;
    });
    const performed = spyOn(TestBed.inject(MoveResolverService), 'performMove').and.callThrough();
    await fight('singles', 'cheat');
    expect(cheat).toHaveBeenCalled();
    expect(state.phase()).toBe('result');
    expect(performed.calls.allArgs().some(([m]) => m.showdownId === 'hyperbeam')).toBeFalse();
  });
});
