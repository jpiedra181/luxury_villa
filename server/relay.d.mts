import type { IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';
export function lanAddress(): string;
export function createRelay(): { upgrade(req: IncomingMessage, socket: Duplex, head: Buffer): boolean };
