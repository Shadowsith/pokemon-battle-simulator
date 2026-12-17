/**
 * Fake gateway connection for room specs: implements the `Connection` contract
 * the room manager codes against (the real one is W2-A's gateway). Records
 * every server message; `onServer` lets a spec script answers.
 */

import type { Connection, InboundMessage, PlayerProfile, ServerMessage } from '../../src/contracts';

let nextConnId = 1;

export interface FakeConnectionOptions {
  clientId?: string;
  avatarId?: string;
  guest?: boolean;
  /** Model label: makes the connection an AI player (its name gets " (AI)"). */
  aiModel?: string;
}

export class FakeConnection implements Connection {
  readonly id: string;
  readonly ip = '127.0.0.1';
  readonly clientId: string | undefined;
  profile: PlayerProfile;
  readonly received: ServerMessage[] = [];
  closed = false;
  closeCode: number | undefined;
  closeReason: string | undefined;
  /** Called for every server message, synchronously from `send`. */
  onServer: ((msg: ServerMessage) => void) | null = null;

  constructor(name: string, opts: FakeConnectionOptions = {}) {
    this.id = `c-${nextConnId++}`;
    this.clientId = opts.clientId;
    this.profile = {
      name,
      avatarId: opts.avatarId ?? 'red',
      guest: opts.guest ?? true,
      ...(opts.aiModel === undefined ? {} : { ai: { model: opts.aiModel } }),
    };
  }

  updateProfile(name: string, avatarId: string): void {
    this.profile = { ...this.profile, name, avatarId };
  }

  send(msg: ServerMessage): void {
    this.received.push(msg);
    this.onServer?.(msg);
  }

  close(code: number, reason: string): void {
    this.closed = true;
    this.closeCode = code;
    this.closeReason = reason;
  }

  /** Every received message of one type, oldest first. */
  of(t: ServerMessage['t']): ServerMessage[] {
    return this.received.filter((msg) => msg.t === t);
  }

  /** The last received message of one type, or undefined. */
  last(t: ServerMessage['t']): ServerMessage | undefined {
    return [...this.received].reverse().find((msg) => msg.t === t);
  }

  /** True once the connection saw one message of type `t`. */
  saw(t: ServerMessage['t']): boolean {
    return this.received.some((msg) => msg.t === t);
  }
}

/** A message router the scripted clients answer through (the gateway's seam). */
export type Router = (conn: Connection, msg: InboundMessage) => void;
