import { MOVE_LIBRARY, Move } from '../../models/move.model';
import { BattlePokemon, freshBoosts, freshStatus } from '../../models/pokemon.model';
import { DamageCalcService } from '../../services/damage-calc.service';
import { StatChangeService } from '../../services/stat-change.service';
import { StatusService } from '../../services/status.service';
import { viewOf } from '../battle/engine/battle-view';
import { BattleEngine } from '../battle/engine/battle-engine';
import { BattleState } from '../battle/engine/battle-state';
import { BroadcastPresenter } from '../battle/engine/broadcast-presenter';
import { EventPlayer } from '../battle/engine/event-player';
import { BattleEvent, BattleView } from '../battle/engine/events';
import { NpcController } from '../battle/engine/npc-controller';
import { Perspective } from '../battle/engine/perspective';
import { HeadlessPresenter } from '../battle/engine/presenter';
import { parseReplayFile, toReplayFile } from './replay-file';
import { ReplayRecorder } from './replay-recorder';
import { ReplayHeader } from './replay.model';

/**
 * The replay round trip (concept section 8): a headless battle recorded
 * through a `BroadcastPresenter` → envelope → JSON → parsed → replayed
 * through an `EventPlayer` into a fresh `BattleState` shows the same final
 * view and the same log lines as the engine that fought the battle.
 */
describe('replay round trip (recording → file → playback)', () => {
  const calc = new DamageCalcService();
  const moveFor = (id: string): Move | undefined => MOVE_LIBRARY.find((m) => m.showdownId === id);

  function mon(dexId: number, types: string[]): BattlePokemon {
    return { dexId, name: `#${dexId}`, maxHp: 300, currentHp: 300, types, status: freshStatus(), boosts: freshBoosts() };
  }

  const PARTY = () => [mon(6, ['fire', 'flying']), mon(9, ['water']), mon(130, ['water', 'flying'])];
  const MOVES = () => [moveFor('flamethrower')!, moveFor('airslash')!];

  it('a recorded battle plays back to the engine\'s final view and log book', async () => {
    // The host fights a mirror battle against the AI on both sides.
    const host = new BattleState(calc);
    host.format.set('singles');
    host.ppSides = { player: true, opponent: true };
    host.playerTeam.set(PARTY());
    host.opponentTeam.set(PARTY());
    host.playerMovesets.set(host.playerTeam().map(MOVES));
    host.opponentMovesets.set(host.opponentTeam().map(MOVES));
    host.activePlayer.set(host.initialActive(3));
    host.activeOpponent.set(host.initialActive(3));
    host.npcNameOverride.set('Gegner');
    host.reseed('replay-round-trip');

    const recorder = new ReplayRecorder();
    const header: ReplayHeader = {
      mode: 'random',
      format: 'singles',
      viewer: { side: 'player', seat: null, role: 'player' },
      trainers: {
        player: { name: '#6', avatarId: 'red' },
        opponent: { name: 'Gegner', avatarId: 'lance' },
      },
      seed: 'replay-round-trip',
      protocol: 6,
    };
    const broadcast = new BroadcastPresenter(host, (e: BattleEvent) => recorder.record(e));
    const engine = new BattleEngine(
      host,
      broadcast,
      {
        player: new NpcController(host, calc, 'player', async () => {}),
        opponent: new NpcController(host, calc, 'opponent', async () => {}),
      },
      calc,
      new StatusService(),
      new StatChangeService(),
    );

    host.phase.set('fight');
    await engine.run();
    broadcast.flush(); // the result itself is no presenter call

    // Saved → file → parsed, exactly what "Replay speichern" then a playback do.
    const saved = recorder.build(host.outcome(), { player: [6, 9, 130], opponent: [6, 9, 130] })!;
    expect(saved.events.length).toBeGreaterThan(0);
    const file = toReplayFile(saved);
    expect(file.length).toBe(saved.summary.bytes);
    const parsed = parseReplayFile(file);

    // The playback: an offline guest around a fresh state.
    const player = new BattleState(calc);
    player.format.set('singles');
    player.npcNameOverride.set('Gegner');
    const playback = new EventPlayer(
      player,
      new HeadlessPresenter(),
      new Perspective('player', () => 'Gegner'),
      moveFor,
    );
    for (const event of parsed.events) playback.push(event);
    await playback.ended;

    const finalView: BattleView = viewOf(host);
    expect(player.phase()).toBe('result');
    expect(player.playerTeam()).toEqual(finalView.playerTeam);
    expect(player.opponentTeam()).toEqual(finalView.opponentTeam);
    expect(player.activePlayer()).toEqual(finalView.activePlayer);
    expect(player.activeOpponent()).toEqual(finalView.activeOpponent);
    expect(player.outcome()).toBe(finalView.outcome);
    expect(player.log()).toEqual(finalView.log);
    // Every log line of the battle reached the playback's log book.
    expect(player.logBook.entries().map((e) => e.line)).toEqual(
      host.logBook.entries().map((e) => e.line),
    );
  });

  it('the recording of an unstarted battle is never built (nothing was recorded)', () => {
    expect(new ReplayRecorder().build('win', { player: [], opponent: [] })).toBeNull();
  });
});
