import { TeamPokemon } from '../models/team.model';
import { SessionInfo } from './transport';
import { LoopbackNetwork, LoopbackTransport } from './loopback-transport';
import { HostSession } from './session';
import { ClientSession } from './client-session';

/** Shared fixtures of the loopback session specs (session.spec.ts, session-spectator.spec.ts). */

export const APP = '1.0.0';

export const legalMoves = async (speciesId: string) =>
  speciesId === 'charizard' ? ['tackle', 'flamethrower'] : ['tackle'];

export const team: TeamPokemon[] = [
  {
    speciesNum: 6,
    speciesId: 'charizard',
    name: 'Glurak',
    types: ['Fire', 'Flying'],
    moves: ['flamethrower', 'tackle'],
    item: 'leftovers'
  }
];

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function setup(hostOpts: Partial<ConstructorParameters<typeof HostSession>[0]> = {}) {
  const network = new LoopbackNetwork();
  const hostTransport = new LoopbackTransport(network);
  const host = new HostSession({
    transport: hostTransport,
    role: 'host',
    name: 'Host',
    avatarId: 'red',
    appVersion: APP,
    legalMoves,
    format: 'singles',
    maxSeats: 2,
    ...hostOpts
  });
  const info = await host.open();
  const clientTransport = new LoopbackTransport(network);
  const client = new ClientSession({
    transport: clientTransport,
    role: 'client',
    name: 'Gast',
    avatarId: 'blue',
    appVersion: APP,
    target: info
  });
  return { network, host, client, clientTransport, info };
}

export function makeClient(
  network: LoopbackNetwork,
  info: { sessionId: string } & object,
  over: Partial<ConstructorParameters<typeof ClientSession>[0]> = {},
) {
  return new ClientSession({
    transport: new LoopbackTransport(network),
    role: 'client',
    name: 'Gast',
    avatarId: 'blue',
    appVersion: APP,
    target: info as never,
    ...over
  });
}
