import type { EntityManager } from '@mikro-orm/sqlite';
import { ConflictException } from '@packages/common';

import type { UntrustedFolder } from '../adapters/adapter.types';
import type { ItemDao } from '../dao/item.dao';
import { asRecord, asString, parseJsonColumn } from './json-util';

/** The folder a stored row says a CLI refused, or null for one that says none. */
export function readUntrustedFolder(value: unknown): UntrustedFolder | null {
  const folder = asRecord(value);
  const path = asString(folder?.path);
  const consequence = asString(folder?.consequence);
  return path === null || path === '' || consequence === null
    ? null
    : { path, consequence };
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
    'this was already tried again — look further down the conversation',
  );
}

/**
 * The folder the failed row at `seq` was refused, and whose row it is. Refused
 * for any other row, and once the user has written since: what failed there is
 * no longer what a press would start again.
 */
export async function refusedFolderAt(
  itemDao: Pick<ItemDao, 'rowAtSeq' | 'latestUserMessage'>,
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
  if (asked !== null && asked.seq > seq) {
    throw folderTrustStale();
  }
  return { folder: refused.path, memberId: row.memberId };
}
