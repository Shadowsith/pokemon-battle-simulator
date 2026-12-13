import { L } from '../log-line';
import { BattleState } from './battle-state';
import { BattlePresenter } from './presenter';

/**
 * The order-26/27 countdowns at the end of the turn, in @pkmn/sim's Residual
 * order (Gen 8): the screens first (Reflect 26, sub-order 1; Light Screen 26,
 * sub-order 2 - the sim sorts handlers by sub-order across both sides, exact
 * ties shuffled by its prng, here kept player-first like every other residual
 * tie), then Tailwind (26, sub-order 5) per side, then Trick Room (27,
 * sub-order 1), then the terrain (27, sub-order 7). Split out of
 * battle-engine.ts to keep that file under 1000 lines.
 */
export async function fieldCountdownPass(s: BattleState, presenter: BattlePresenter): Promise<void> {
  for (const ended of s.tickScreens()) {
    s.log.set(
      L('battle.log.screen.end', {
        screen: L(`battle.screenName.${ended.screen}`),
        team: L(ended.side === 'player' ? 'battle.log.teamPlayer' : 'battle.log.teamOpponent'),
      }),
    );
    await presenter.wait(800);
  }
  for (const side of s.tickTailwind()) {
    s.log.set(
      L('battle.log.tailwind.end', {
        team: L(side === 'player' ? 'battle.log.teamPlayer' : 'battle.log.teamOpponent'),
      }),
    );
    await presenter.wait(800);
  }
  if (s.tickTrickRoom()) {
    s.log.set(L('battle.log.trickRoom.end'));
    await presenter.wait(800);
  }
  const endedTerrain = s.tickTerrain();
  if (endedTerrain) {
    s.log.set(L('battle.log.terrain.end', { terrain: L(`battle.terrainName.${endedTerrain}`) }));
    await presenter.wait(800);
  }
}
