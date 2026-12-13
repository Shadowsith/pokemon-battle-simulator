/**
 * Anti-cheat specs of the doc's Verification lists
 * (docs/multiplayer-server-concept.md, "Anti-cheat" / "Abuse"), plan
 * online-server.md §5.5: every hostile message is rejected or the offending
 * connection is closed — and a second room on the same server keeps running.
 *
 * All clients are the app's real `ServerTransport` + `ClientSession` stacks
 * against one in-process `createApp`; hostile frames go out through the same
 * socket the transport owns.
 */

import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { PROTOCOL_VERSION } from '../../src/app/core/multiplayer/protocol';
import {
  closeOnlineApps,
  connectClient,
  learnsetTable,
  legalMon,
  makeBattleRoom,
  roomOf,
  startOnlineApp,
  until,
  untilRoom,
  type App,
  type OnlineClient,
  type RecordedRequest,
} from './helpers/online-clients';
import type { LegalMon } from './helpers/fixtures';

let app: App;
let url: string;

before(async () => {
  const started = await startOnlineApp();
  app = started.app;
  url = started.url;
});

after(async () => {
  await closeOnlineApps();
});

/** One surviving second room: its two clients are closed with the assertion. */
interface SurvivorRoom {
  code: string;
  clients: OnlineClient[];
}

/**
 * A second room on the same server with its own battle; every spec asserts it
 * still finishes after the hostile input — the abuse affects only the abuser.
 */
async function secondRoomThatMustSurvive(): Promise<SurvivorRoom> {
  const room = await makeBattleRoom(url);
  return { code: room.code, clients: [room.host, room.guest] };
}

/** Waits for the second room's battle to finish (the isolation assertion), then closes its clients. */
async function assertSecondRoomSurvives(room: SurvivorRoom): Promise<void> {
  await untilRoom(app, room.code, 'finished', 60_000);
  for (const client of room.clients) await client.close();
}

/** Small real-time pause (no fake timers in this suite). */
function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** One strictly legal wire mon (the same fixture the other specs use). */
async function legalTeam(speciesId: string): Promise<LegalMon[]> {
  const table = await learnsetTable();
  return [legalMon(table, speciesId)];
}

/** A battle room whose guest holds its first `hold` requests (the spec answers them explicitly; later ones are answered with the first legal option). */
async function battleRoomWithManualGuest(hold: number): Promise<{
  code: string;
  host: OnlineClient;
  guest: OnlineClient;
  guestRequests: RecordedRequest[];
}> {
  const guestRequests: RecordedRequest[] = [];
  const { code, host, guest } = await makeBattleRoom(url, {
    guest: {
      name: 'Ben',
      onRequest: (_client, msg) => {
        if (guestRequests.length >= hold) return false;
        guestRequests.push(msg);
        return true; // held: the spec answers explicitly
      },
    },
  });
  return { code, host, guest, guestRequests };
}

describe('anti-cheat: hostile input is rejected or disconnected, other rooms keep running', () => {
  it('a message that fails the schema closes the connection (1008), the second room finishes', async () => {
    const survivor = await secondRoomThatMustSurvive();
    const { host, guest } = await makeBattleRoom(url);
    // A `command` without requestId / answer: valid MessagePack, invalid schema.
    guest.sendRaw({ v: PROTOCOL_VERSION, t: 'command' });
    await until(() => guest.lastCloseCode !== null, 5_000);
    assert.equal(guest.lastCloseCode, 1008, 'schema violations close with policy violation');
    assert.ok(!host.dropped, 'the other seat in the room keeps its connection');
    guest.dropForGood();
    await assertSecondRoomSurvives(survivor);
    await host.close();
  });

  it('a command outside the open request is ignored; the battle continues to its result', async () => {
    const survivor = await secondRoomThatMustSurvive();
    const { code, host, guest, guestRequests } = await battleRoomWithManualGuest(1);
    await until(() => guestRequests.length > 0 && host.requests.length > 0, 15_000);
    const eventsBefore = guest.eventsBySeq.size;
    // An answer to a request that was never opened for this seat.
    guest.session!.sendAnswer('opponent-999', { kind: 'commands', cmds: [null] }, 'main');
    await until(() => guest.eventsBySeq.size > eventsBefore || false, 300).catch(() => undefined);
    assert.equal(guest.eventsBySeq.size, eventsBefore, 'the phantom answer had no effect');
    assert.equal(roomOf(app, code)!.status, 'running', 'the battle is still waiting');
    guest.answer(guestRequests[0]!); // the real answer still works
    await untilRoom(app, code, 'finished', 60_000);
    await assertSecondRoomSurvives(survivor);
    await host.close();
    await guest.close();
  });

  it('a command that is not among the offered options is ignored (the engine falls back), the battle still finishes', async () => {
    const survivor = await secondRoomThatMustSurvive();
    const { code, host, guest, guestRequests } = await battleRoomWithManualGuest(1);
    await until(() => guestRequests.length > 0, 15_000);
    const request = guestRequests[0]!.request;
    assert.equal(request.kind, 'commands');
    assert.ok(request.requests[0]!.moves.length > 0, 'moves were offered');
    // A switch to a party index that is not among the offered options.
    guest.session!.sendAnswer(
      request.requestId,
      { kind: 'commands', cmds: [{ kind: 'switch', to: 5 }] },
      'main',
    );
    await untilRoom(app, code, 'finished', 60_000);
    // A commanded switch recalls the switching mon; the only sendOut calls in
    // a 1-mon-per-side battle are the two initial ones. The hostile switch to
    // an unoffered index executed no recall — the engine's fallback picked.
    const recalls = [...guest.eventsBySeq.values()].filter((event) => event.call?.m === 'recall');
    assert.equal(recalls.length, 0, 'the hostile switch was not executed');
    await assertSecondRoomSurvives(survivor);
    await host.close();
    await guest.close();
  });

  it('a command answering the other seat\'s request is ignored; the battle continues to its result', async () => {
    const survivor = await secondRoomThatMustSurvive();
    const { code, host, guest, guestRequests } = await battleRoomWithManualGuest(1);
    await until(() => guestRequests.length > 0, 15_000);
    const eventsBefore = guest.eventsBySeq.size;
    // The host seat (seat 1) plays the engine's 'player' side; its requests
    // are 'player-N'. Answering one from the guest's connection must do
    // nothing: the room routes a command to its own seat only.
    guest.session!.sendAnswer(
      'player-1',
      { kind: 'forfeit' },
      'main',
    );
    await until(() => guest.eventsBySeq.size > eventsBefore || false, 300).catch(() => undefined);
    assert.equal(guest.eventsBySeq.size, eventsBefore, 'the foreign command had no effect');
    assert.equal(roomOf(app, code)!.status, 'running', 'nobody forfeited');
    guest.answer(guestRequests[0]!);
    await untilRoom(app, code, 'finished', 60_000);
    await assertSecondRoomSurvives(survivor);
    await host.close();
    await guest.close();
  });

  it('setTeam after ready un-readies the seat; the battle starts only after ready again', async () => {
    const survivor = await secondRoomThatMustSurvive();
    const table = await learnsetTable();
    const host = await connectClient(url, { name: 'Anna' });
    const welcome = await host.hostRoom('pvp-1v1');
    const code = welcome.sessionId;
    const guest = await connectClient(url, { name: 'Ben' });
    await guest.joinCode(code);
    host.setTeam([legalMon(table, 'blastoise')]);
    guest.setTeam([legalMon(table, 'charizard')]);
    await until(
      () => host.lobbies.at(-1)?.seats.filter((s) => s.seat > 0).every((s) => s.teamPreview !== null) === true,
      15_000,
    );
    host.setReady(true);
    await until(
      () => host.lobbies.some((lobby) => lobby.seats.find((s) => s.seat === 1)?.ready === true) === true,
      5_000,
    );
    // The ready seat sends a new team: the session must un-ready it again.
    host.setTeam([legalMon(table, 'blastoise')]);
    await until(
      () => host.lobbies.at(-1)?.seats.find((s) => s.seat === 1)?.ready === false,
      5_000,
    );
    // The second seat readies up, but the revoked ready state keeps the room
    // in the lobby: `setTeam` after `ready` cannot sneak into a started battle.
    guest.setReady(true);
    await sleep(400);
    assert.equal(roomOf(app, code)!.status, 'open', 'no battle while a ready state was revoked');
    host.setReady(true);
    await untilRoom(app, code, 'finished', 60_000);
    await assertSecondRoomSurvives(survivor);
    await host.close();
    await guest.close();
  });

  it('an illegal team (unknown species) is rejected with teamRejected', async () => {
    const survivor = await secondRoomThatMustSurvive();
    const table = await learnsetTable();
    const host = await connectClient(url, { name: 'Anna' });
    await host.hostRoom('pvp-1v1');
    const badTeam = [{ ...legalMon(table, 'blastoise'), speciesId: 'nosuchmon', name: 'Fake' }];
    host.setTeam(badTeam);
    await until(() => host.teamRejections.length > 0, 5_000);
    assert.ok(host.teamRejections[0]!.length > 0, 'the rejection carries a German reason');
    assert.ok(
      host.lobbies.every((lobby) => lobby.seats.find((s) => s.seat === 1)?.teamPreview == null),
      'the seat holds no team',
    );
    await assertSecondRoomSurvives(survivor);
    await host.close();
  });

  it('an illegal team (move outside the learnset) is rejected with teamRejected', async () => {
    const survivor = await secondRoomThatMustSurvive();
    const table = await learnsetTable();
    const host = await connectClient(url, { name: 'Anna' });
    await host.hostRoom('pvp-1v1');
    const badTeam = [{ ...legalMon(table, 'blastoise'), moves: ['spacialrend'] }];
    host.setTeam(badTeam);
    await until(() => host.teamRejections.length > 0, 5_000);
    assert.match(host.teamRejections[0]!, /nicht erlernen/, 'the reason names the unlearnable move');
    await assertSecondRoomSurvives(survivor);
    await host.close();
  });

  it('an illegal team (ability that does not fit the species) is rejected with teamRejected', async () => {
    const survivor = await secondRoomThatMustSurvive();
    const table = await learnsetTable();
    const host = await connectClient(url, { name: 'Anna' });
    await host.hostRoom('pvp-1v1');
    const badTeam = [{ ...legalMon(table, 'blastoise'), ability: 'flashfire' }];
    host.setTeam(badTeam);
    await until(() => host.teamRejections.length > 0, 5_000);
    assert.match(host.teamRejections[0]!, /Fähigkeit/, 'the reason names the ability problem');
    await assertSecondRoomSurvives(survivor);
    await host.close();
  });

  it('an oversized team (7 Pokémon) is refused: the schema caps teams at 6 and the connection is closed', async () => {
    const survivor = await secondRoomThatMustSurvive();
    const table = await learnsetTable();
    const host = await connectClient(url, { name: 'Anna' });
    await host.hostRoom('pvp-1v1');
    const badTeam = Array.from({ length: 7 }, () => legalMon(table, 'blastoise'));
    host.sendRaw({ v: PROTOCOL_VERSION, t: 'setTeam', team: badTeam });
    await until(() => host.lastCloseCode !== null, 5_000);
    assert.equal(host.lastCloseCode, 1008, 'a 7-Pokémon team violates the wire schema');
    assert.ok(
      host.lobbies.every((lobby) => lobby.seats.find((s) => s.seat === 1)?.teamPreview == null),
      'the seat holds no team',
    );
    host.dropForGood();
    await assertSecondRoomSurvives(survivor);
  });

  it('client-sent HP / result / seq fields are ignored; host-type messages are refused', async () => {
    const survivor = await secondRoomThatMustSurvive();
    const { code, host, guest, guestRequests } = await battleRoomWithManualGuest(1);
    await until(() => guestRequests.length > 0, 15_000);
    const request = guestRequests[0]!.request;
    assert.equal(request.kind, 'commands');
    const moveId = request.requests[0]!.moves[0]!.moveId;
    // A clean answer carrying hostile extra fields: the schema strips them, so
    // the command behaves exactly like the clean one and nothing else changes.
    guest.sendRaw({
      v: PROTOCOL_VERSION,
      t: 'command',
      battle: 'main',
      requestId: request.requestId,
      answer: { kind: 'commands', cmds: [{ kind: 'move', moveId, target: null }] },
      hp: 0,
      result: 'win',
      seq: 999_999_999,
    });
    await untilRoom(app, code, 'finished', 60_000);
    assert.ok(!guest.dropped, 'the stripped command did not disturb the connection');
    const moveCalls = [...guest.eventsBySeq.values()].filter((event) => event.call?.m === 'playMove');
    assert.ok(moveCalls.length > 0, 'the answered move executed');
    // A client may not even send a host-type message: events belong to the server.
    const intruder = await connectClient(url, { name: 'Eve' });
    intruder.sendRaw({ v: PROTOCOL_VERSION, t: 'events', battle: 'main', fromSeq: 0, events: [] });
    await until(() => intruder.lastCloseCode !== null, 5_000);
    assert.equal(intruder.lastCloseCode, 1008, 'a forged events message closes the connection');
    await assertSecondRoomSurvives(survivor);
    await host.close();
    await guest.close();
    intruder.dropForGood();
  });

  it('a replayed old command is ignored; the battle continues to its result', async () => {
    const survivor = await secondRoomThatMustSurvive();
    const { code, host, guest, guestRequests } = await battleRoomWithManualGuest(2);
    await until(() => guestRequests.length > 0, 15_000);
    const first = guestRequests[0]!;
    guest.answer(first);
    await until(() => guestRequests.length > 1, 15_000); // the next request is open
    const eventsBefore = guest.eventsBySeq.size;
    // The same answer again, while a different request is open.
    guest.answer(first);
    await until(() => guest.eventsBySeq.size > eventsBefore || false, 300).catch(() => undefined);
    assert.equal(guest.eventsBySeq.size, eventsBefore, 'the replay changed nothing');
    assert.equal(roomOf(app, code)!.status, 'running');
    guest.answer(guestRequests[1]!);
    await untilRoom(app, code, 'finished', 60_000);
    await assertSecondRoomSurvives(survivor);
    await host.close();
    await guest.close();
  });

  it('flooding commands disconnects the flooder (1008), the second room finishes', async () => {
    const survivor = await secondRoomThatMustSurvive();
    const { host, guest } = await makeBattleRoom(url, {
      guest: {
        name: 'Ben',
        onRequest: () => true, // hold every request; this seat only floods
      },
    });
    // The command bucket holds a burst of 40: the 41st message closes.
    for (let i = 0; i < 45; i++) {
      guest.sendRaw({
        v: PROTOCOL_VERSION,
        t: 'command',
        battle: 'main',
        requestId: `flood-${i}`,
        answer: { kind: 'commands', cmds: [null] },
      });
    }
    await until(() => guest.lastCloseCode !== null, 5_000);
    assert.equal(guest.lastCloseCode, 1008, 'flooding closes with policy violation');
    assert.ok(!host.dropped, 'the other seat keeps its connection');
    guest.dropForGood();
    await assertSecondRoomSurvives(survivor);
    await host.close();
  });
});
