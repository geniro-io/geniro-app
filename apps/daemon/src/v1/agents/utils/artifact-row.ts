import { ArtifactKindSchema, type RunArtifactWire } from '../chat.types';
import { parseJsonColumn } from './json-util';

function text(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null;
  }
  const trimmed = value.trim();
  return trimmed.length === 0 ? null : trimmed;
}

/**
 * One stored row as the listing names it, or null when it cannot address a
 * page.
 *
 * Every field but `summary` is required: without an id, a version and a key
 * there is no URL to frame, so a row missing any of them describes a page
 * nobody can open and listing it would put a dead row in the panel. The same
 * reading `readPublishedArtifact` takes on the renderer side — this is a
 * projection of a `z.unknown()` payload either way, so both readers have to be
 * defensive about it independently.
 */
export function readArtifactRow(row: {
  seq: number;
  payload: string;
  createdAt: Date;
}): RunArtifactWire | null {
  // The column holds JSON TEXT (`Item.payload` is a string), so it is parsed
  // here rather than read as an object — reading it as one drops every row,
  // silently, which is exactly what this route did until a live call found it.
  const payload: unknown = parseJsonColumn(row.payload);
  if (typeof payload !== 'object' || payload === null) {
    return null;
  }
  const bag = payload as Record<string, unknown>;
  const artifactId = text(bag.artifactId);
  const title = text(bag.title);
  const key = text(bag.key);
  const { version } = bag;
  if (
    artifactId === null ||
    title === null ||
    key === null ||
    typeof version !== 'number' ||
    !Number.isInteger(version) ||
    version < 1
  ) {
    return null;
  }
  return {
    artifactId,
    version,
    title,
    summary: text(bag.summary),
    key,
    at: row.createdAt.toISOString(),
    seq: row.seq,
    kind: ArtifactKindSchema.safeParse(bag.kind).data ?? null,
  };
}
