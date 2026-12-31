import { createHash } from 'node:crypto';
import type { BigIntStats } from 'node:fs';

const FIXED_STAT_BYTES = 40;
const EXTENDED_FLAG = 0x4000;
const SECOND_NS = 1_000_000_000n;

export type ObjectFormat = 'sha1' | 'sha256';

function writeStats(index: Buffer, at: number, stats: BigIntStats): void {
  const fields: [number, bigint][] = [
    [0, stats.ctimeNs / SECOND_NS],
    [4, stats.ctimeNs % SECOND_NS],
    [8, stats.mtimeNs / SECOND_NS],
    [12, stats.mtimeNs % SECOND_NS],
    [16, stats.dev],
    [20, stats.ino],
    [28, stats.uid],
    [32, stats.gid],
    [36, stats.size],
  ];
  for (const [offset, value] of fields) {
    index.writeUInt32BE(Number(BigInt.asUintN(32, value)), at + offset);
  }
}

/** The prefix length a version 4 entry drops from the name before it. */
function readVarint(index: Buffer, start: number): [number, number] {
  let at = start;
  let byte = index.readUInt8(at++);
  let value = byte & 0x7f;
  while ((byte & 0x80) !== 0) {
    byte = index.readUInt8(at++);
    value = ((value + 1) << 7) + (byte & 0x7f);
  }
  return [value, at];
}

/**
 * A git index (`gitformat-index`, versions 2 to 4) in which each named entry
 * records the file as `stats` found it, its content left as it was. Null for a
 * layout this does not know.
 *
 * git itself can only learn a file's stats by reading the whole file through
 * its clean filter, which for git-lfs writes a second copy of it.
 */
export function withFileStats(
  source: Buffer,
  format: ObjectFormat,
  stats: ReadonlyMap<string, BigIntStats>,
): Buffer | null {
  const index = Buffer.from(source);
  const version = index.readUInt32BE(4);
  if (index.toString('latin1', 0, 4) !== 'DIRC' || version < 2 || version > 4) {
    return null;
  }
  const oidBytes = format === 'sha1' ? 20 : 32;
  const count = index.readUInt32BE(8);
  let at = 12;
  let name: Buffer = Buffer.alloc(0);
  for (let entry = 0; entry < count; entry += 1) {
    const flagsAt = at + FIXED_STAT_BYTES + oidBytes;
    const extended = (index.readUInt16BE(flagsAt) & EXTENDED_FLAG) !== 0;
    let nameAt = flagsAt + (extended ? 4 : 2);
    let kept: Buffer = Buffer.alloc(0);
    if (version === 4) {
      const [dropped, suffixAt] = readVarint(index, nameAt);
      kept = name.subarray(0, name.length - dropped);
      nameAt = suffixAt;
    }
    const end = index.indexOf(0, nameAt);
    name = Buffer.concat([kept, index.subarray(nameAt, end)]);
    const found = stats.get(name.toString());
    if (found !== undefined) {
      writeStats(index, at, found);
    }
    at = version === 4 ? end + 1 : at + ((end - at + 8) & ~7);
  }
  const body = index.subarray(0, index.length - oidBytes);
  const trailer = index.subarray(index.length - oidBytes);
  // `index.skipHash` leaves zeros here.
  if (trailer.some((byte) => byte !== 0)) {
    createHash(format).update(body).digest().copy(trailer);
  }
  return index;
}
