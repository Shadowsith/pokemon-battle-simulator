/**
 * Shared fixtures of the room specs: legal teams (strict validation against
 * the real learnsets file), a scripted client that always picks the first
 * legal option, and small async helpers.
 */

import { Dex } from '@pkmn/sim';
import { MOVE_DEX } from '../../../src/app/core/battle/move-dex';
import { MOVE_LIBRARY } from '../../../src/app/core/models/move.model';
import { PROTOCOL_VERSION } from '../../../src/app/core/multiplayer/protocol';
import type { Connection, InboundMessage, OnlineMode } from '../../src/contracts';
import { loadLearnsets } from '../../src/room/room-dex';
import type { FakeConnection, Router } from './fake-connection';

export type { Router } from './fake-connection';

const SPECIES_DEX = Dex.forGen(6);

/** The learnsets table (loaded once per process, see room-dex.ts). */
export async function learnsetTable(): Promise<Record<string, readonly string[]>> {
  const learnsets = await loadLearnsets();
  return learnsets.table as Record<string, readonly string[]>;
}

/** Learnable, MOVE_LIBRARY-known, damaging moves of a species (up to `max`). */
export function damagingMoves(table: Record<string, readonly string[]>, speciesId: string, max = 4): string[] {
  const learnset = table[speciesId] ?? [];
  const moves = learnset.filter((moveId) => {
    const known = MOVE_LIBRARY.find((m) => m.showdownId === moveId);
    return !!known && (MOVE_DEX.moves.get(moveId)?.basePower ?? 0) > 0;
  });
  return moves.slice(0, max);
}

/** One wire team entry that strict validation accepts. */
export interface LegalMon {
  speciesNum: number;
  speciesId: string;
  types: string[];
  moves: string[];
  item: null;
}

/** A legal one-Pokémon team entry for `speciesId` (damaging learnable moves only). */
export function legalMon(table: Record<string, readonly string[]>, speciesId: string): LegalMon {
  const species = SPECIES_DEX.species.get(speciesId);
  const moves = damagingMoves(table, speciesId);
  if (!moves.length) throw new Error(`no damaging moves for ${speciesId}`);
  return {
    speciesNum: species.num,
    speciesId,
    types: [...species.types],
    moves,
    item: null,
  };
}

/**
 * Scripted client behaviour (AC: "always the first legal option"): answers
 * every request with the first move / switch / party option, and pongs the
 * host's keepalive pings like a real client.
 */
export function scriptClient(conn: FakeConnection, route: Router): void {
  conn.onServer = (msg) => {
    if (msg.t === 'ping') {
      route(conn, { v: PROTOCOL_VERSION, t: 'pong' });
      return;
    }
    if (msg.t !== 'request') return;
    const request = msg.request;
    if (request.kind === 'commands') {
      const cmds = request.requests.map((req) => {
        const move = req.moves[0];
        if (move) return { kind: 'move' as const, moveId: move.moveId, target: null };
        const to = req.switches[0];
        return to === undefined ? null : ({ kind: 'switch' as const, to } as const);
      });
      route(conn, {
        v: PROTOCOL_VERSION,
        t: 'command',
        battle: msg.battle,
        requestId: request.requestId,
        answer: { kind: 'commands', cmds },
      });
      return;
    }
    route(conn, {
      v: PROTOCOL_VERSION,
      t: 'command',
      battle: msg.battle,
      requestId: request.requestId,
      answer: { kind: 'pick', partyIdx: request.options[0] },
    });
  };
}

/** Let pending promise chains run (no timers involved: the engine is headless). */
export async function flush(rounds = 25): Promise<void> {
  for (let i = 0; i < rounds; i++) await Promise.resolve();
}

/**
 * Waits (real timers) until `predicate` holds; fails the test on timeout.
 * Not for specs that enabled `mock.timers` — use {@link flush} there.
 */
export async function until(predicate: () => boolean, timeoutMs = 10_000): Promise<void> {
  const start = Date.now();
  while (!predicate()) {
    if (Date.now() - start > timeoutMs) throw new Error('until: timed out');
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

/** The room code a connection's `roomCreated` message carried. */
export function codeOf(conn: FakeConnection): string {
  const created = conn.last('roomCreated') as { code: string } | undefined;
  if (!created) throw new Error('no roomCreated received');
  return created.code;
}

/** `createRoom` routed through the manager, awaited until the client sees it. */
export async function createRoom(
  manager: { route(conn: Connection, msg: InboundMessage): void },
  conn: FakeConnection,
  opts: { mode: OnlineMode; visibility?: 'public' | 'private'; format?: 'singles' | 'doubles' },
): Promise<string> {
  const before = conn.of('roomCreated').length;
  manager.route(conn, {
    v: PROTOCOL_VERSION,
    t: 'createRoom',
    mode: opts.mode,
    format: opts.format ?? 'singles',
    visibility: opts.visibility ?? 'public',
  });
  await until(() => conn.of('roomCreated').length > before);
  return codeOf(conn);
}
