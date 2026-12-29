import { createHash } from 'node:crypto';

import type { RawRow } from '../dao/machine-copy.dao';

export function digestOf(value: unknown): string {
  return createHash('sha256')
    .update(typeof value === 'string' ? value : JSON.stringify(value))
    .digest('base64url')
    .slice(0, 32);
}

/** Column order is the reader's own, so the digest goes by name. */
export function digestOfRows(rows: readonly RawRow[]): string {
  return digestOf(
    rows.map((row) =>
      Object.entries(row).toSorted(([a], [b]) => (a < b ? -1 : 1)),
    ),
  );
}

export function messageDigests(
  rows: readonly RawRow[],
): { seq: number; digest: string }[] {
  return rows.map((row) => ({
    seq: Number(row.seq),
    digest: digestOf(String(row.payload)),
  }));
}
