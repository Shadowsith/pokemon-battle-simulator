import { BattleEvent, EngineConfig, WireRequest } from '../battle/engine/events';
import { TeamPokemon } from '../models/team.model';
import { DamageCalcService } from '../services/damage-calc.service';
import { StatChangeService } from '../services/stat-change.service';
import { StatusService } from '../services/status.service';
import { BackgroundBattle } from './background-battle';
import { HostBattle } from './host-battle';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const team: TeamPokemon[] = [
  { speciesNum: 6, speciesId: 'charizard', name: 'Glurak', types: ['Fire', 'Flying'], moves: ['tackle'], item: null }
];

const config: EngineConfig = {
  sessionId: 's1',
  mode: 'tournament',
  format: 'singles',
  seed: 'seed-1',
  seats: [
    { seat: 1, side: 'player', pos: null, name: 'A', avatarId: 'a', npc: false },
    { seat: 2, side: 'opponent', pos: null, name: 'B', avatarId: 'b', npc: false }
  ],
  teams: { 1: team, 2: team },
  tournament: { round: 0, index: 0 }
};

const deps = { calc: new DamageCalcService(), status: new StatusService(), statChange: new StatChangeService() };

function harness() {
  const events: BattleEvent[] = [];
  const requests: { seat: number; req: WireRequest }[] = [];
  let winner: number | null = null;
  const battle = new HostBattle('0:0', [1, 2], config, () => {});
  const bg = new BackgroundBattle(
    battle,
    1,
    2,
    deps,
    (_fromSeq, evs) => events.push(...evs),
    (seat, req) => requests.push({ seat, req }),
    (w) => (winner = w),
  );
  const answerAll = () => {
    for (const { seat, req } of requests.splice(0)) {
      if (req.kind === 'commands') {
        bg.answer(seat, req.requestId, {
          kind: 'commands',
          cmds: req.requests.map(() => ({ kind: 'move', moveId: 'tackle', target: null }))
        });
      } else {
        bg.answer(seat, req.requestId, { kind: 'pick', partyIdx: req.options[0] ?? 0 });
      }
    }
  };
  return { bg, events, requests, answerAll, won: () => winner };
}

describe('BackgroundBattle (host-side guest vs guest)', () => {
  it('plays a full headless battle between two remote seats and reports the winner', async () => {
    const { bg, events, answerAll, won } = harness();
    const pump = (async () => {
      while (won() === null) {
        answerAll();
        await sleep(5);
      }
    })();
    const winner = await Promise.race([bg.ended, pump.then(() => bg.ended)]);
    expect([1, 2]).toContain(winner);
    expect(won()).toBe(winner);
    // The engine really played: a result patch with the outcome went out.
    expect(events.some((e) => e.patch?.outcome === 'win' || e.patch?.outcome === 'loss')).toBe(true);
    bg.dispose();
  });

  it('a forfeited seat loses: the other seat wins', async () => {
    const { bg, requests } = harness();
    while (!requests.length) await sleep(5);
    bg.forfeitSeat(2);
    expect(await bg.ended).toBe(1);
    bg.dispose();
  });

  it('a forfeit answer from a guest ends the battle with the other side winning', async () => {
    const { bg, requests } = harness();
    while (!requests.length) await sleep(5);
    bg.answer(requests[0].seat, requests[0].req.requestId, { kind: 'forfeit' });
    const winner = await bg.ended;
    expect(winner).toBe(requests[0].seat === 1 ? 2 : 1);
    bg.dispose();
  });
});
