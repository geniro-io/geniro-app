import { createHash } from 'node:crypto';

import type { AccessKey, StartChat } from '../external-api.types';

/** RFC 4122 version 5: the same key and number name the same chat on every daemon. */
export function chatIdOf(key: AccessKey, idempotencyKey: string): string {
  return uuid5(key.id, `chat:${idempotencyKey}`);
}

export function messageIdOf(
  key: AccessKey,
  chatId: string,
  idempotencyKey: string,
): string {
  return uuid5(key.id, `message:${chatId}:${idempotencyKey}`);
}

export function startDigestOf({ agent, project, message }: StartChat): string {
  return createHash('sha256')
    .update(JSON.stringify([agent, project ?? null, message]))
    .digest('hex');
}

function uuid5(namespace: string, name: string): string {
  const bytes = createHash('sha1')
    .update(Buffer.from(namespace.replaceAll('-', ''), 'hex'))
    .update(name)
    .digest()
    .subarray(0, 16);
  bytes[6] = (bytes[6]! & 0x0f) | 0x50;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = bytes.toString('hex');
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    hex.slice(12, 16),
    hex.slice(16, 20),
    hex.slice(20),
  ].join('-');
}
