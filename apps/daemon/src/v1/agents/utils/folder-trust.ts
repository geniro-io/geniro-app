import type { EntityManager } from '@mikro-orm/sqlite';
import { ConflictException } from '@packages/common';

import type { UntrustedFolder } from '../adapters/adapter.types';
import type { ItemDao } from '../dao/item.dao';
import { asRecord, asString, parseJsonColumn } from './json-util';

/** The folder a stored row says a CLI refused, or null for one that says none. */
export function readUntrustedFolder(value: unknown): UntrustedFolder | null {
  const folder = asRecord(value);
  const path = asString(folder?.path);
  const press = asString(folder?.press);
  const consequence = asString(folder?.consequence);
  return path === null || path === '' || press === null || consequence === null
    ? null
    : { path, press, consequence };
}

export function folderNotRefused(): ConflictException {
  return new ConflictException(
    'FOLDER_NOT_REFUSED',
    'no folder is waiting for your trust here',
  );
}

export function folderTrustStale(): ConflictException {
  return new ConflictException(
    'FOLDER_TRUST_STALE',
    'this was already answered or tried again — look further down the conversation',
  );
}

/**
 * The rows an agent writes when it works on a message or ends its turn. One of
 * them after the refused row closes it: another CLI of the agent's pool took
 * the message, and a press would have it done twice.
 *
 * TWIN PARSER: `WORKED_KINDS` in `apps/ui/src/renderer/chats/folder-trust.ts`.
 */
const WORKED_KINDS = [
  'message',
  'reasoning',
  'tool_call',
  'turn_complete',
  'turn_cancelled',
  'error',
] as const;

/**
 * The folder the failed row at `seq` was refused, and whose row it is. Refused
 * for any other row, and once the user wrote or that agent worked since: what
 * failed there is no longer what a press would start again.
 */
export async function refusedFolderAt(
  itemDao: Pick<ItemDao, 'rowAtSeq' | 'latestUserMessage' | 'hasOwnRowAfter'>,
  runId: string,
  seq: number,
  em: EntityManager,
): Promise<{ folder: string; memberId: string | null }> {
  const row = await itemDao.rowAtSeq(runId, seq, em);
  const payload = asRecord(parseJsonColumn(row?.payload));
  const refused = readUntrustedFolder(
    asRecord(payload?.detail)?.untrustedFolder,
  );
  if (
    row?.kind !== 'error' ||
    refused === null ||
    asString(payload?.callId) !== null
  ) {
    throw folderNotRefused();
  }
  const asked = await itemDao.latestUserMessage(runId, em);
  if (
    (asked !== null && asked.seq > seq) ||
    (await itemDao.hasOwnRowAfter(runId, row.memberId, WORKED_KINDS, seq, em))
  ) {
    throw folderTrustStale();
  }
  return { folder: refused.path, memberId: row.memberId };
}
