import { createHash } from 'node:crypto';

import { HOST_MEMORY_SEARCH_TOOL } from '../../agents/chat.types';
import {
  anyTermMatchQuery,
  chatTextQueryTerms,
} from '../../agents/utils/chat-text-query';
import { clipCardText } from '../../agents/utils/resource-card-values';
import { redactSecrets } from '../../diagnostics/utils/redact';
import {
  MEMORY_INDEX_MATCH_TERMS,
  MEMORY_INDEX_MAX_BYTES,
  MEMORY_INDEX_PREFACE,
  MEMORY_INDEX_RELEVANT_MAX_BYTES,
  MEMORY_RESULT_PREFACE,
  MEMORY_TITLE_SHOWN_CHARS,
  type MemoryEntry,
  type MemoryHit,
} from '../memory.types';

/** A shorter word of a first message matches nearly every note, so it is not searched for. */
const MATCH_TERM_MIN_CHARS = 3;

const EXCERPT_CHARS = 160;

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * One line naming an entry: handle, revision, scope, type and title.
 *
 * TWIN PARSER: `memoryToolEntryOf` in `apps/ui/src/renderer/chats/memory-tool-row.tsx`
 * reads this text for the transcript row, and `memory-usage-history.ts` beside
 * this file for the usage backfill; reword it there too.
 */
export function memoryEntryLine(
  entry: Pick<
    MemoryHit,
    'handle' | 'rev' | 'projectId' | 'teamSlug' | 'type' | 'title'
  >,
): string {
  const scope =
    entry.teamSlug !== null
      ? 'this team'
      : entry.projectId === null
        ? 'global'
        : 'this project';
  return `${entry.handle} (rev ${entry.rev}, ${scope}, ${entry.type}) — ${entry.title}`;
}

/**
 * A title as a list shows it, masked before it is cut so that no part of a
 * secret is left showing; the entry keeps the whole one.
 */
export function shownTitle(title: string): string {
  return clipCardText(redactSecrets(title), MEMORY_TITLE_SHOWN_CHARS);
}

/** A search hit as the memory tools list it: its line, then its excerpt. */
export function memoryHitLine(hit: MemoryHit): string {
  return `- ${memoryEntryLine({ ...hit, title: shownTitle(hit.title) })}: ${hit.excerpt}`;
}

/**
 * The block a call's opening message carries for the entries its brief
 * matches, whole lines only within `maxBytes`, masked, and the ids it quoted;
 * null for none that fit. A title is put on one line, so no entry can open a
 * line of its own in the message.
 */
export function memoryBriefText(
  hits: readonly MemoryHit[],
  maxBytes: number,
): { text: string; ids: string[] } | null {
  const head = `[geniro] ${MEMORY_RESULT_PREFACE}`;
  const foot = 'Read whole entries with memory_read.';
  const lines: string[] = [];
  const ids: string[] = [];
  let bytes = Buffer.byteLength(`${head}\n${foot}`);
  for (const hit of hits) {
    const line = redactSecrets(
      memoryHitLine({
        ...hit,
        // Before the title goes on one line, where a secret would no longer match.
        title: redactSecrets(hit.title).replace(/\s+/g, ' '),
      }),
    );
    const size = Buffer.byteLength(`\n${line}`);
    if (bytes + size > maxBytes) {
      break;
    }
    lines.push(line);
    ids.push(hit.id);
    bytes += size;
  }
  return lines.length === 0
    ? null
    : { text: [head, ...lines, foot].join('\n'), ids };
}

/**
 * A run's memory index: one line per entry, in the order given, cut on whole
 * lines at `MEMORY_INDEX_MAX_BYTES` with a footer counting what was left out —
 * its text (null for no entries) and the ids of the entries that fit.
 */
export function memoryIndexOf(
  entries: MemoryEntry[],
  now: Date,
): { text: string | null; ids: string[] } {
  if (entries.length === 0) {
    return { text: null, ids: [] };
  }
  const lines = [MEMORY_INDEX_PREFACE];
  const ids: string[] = [];
  const roomForFooter = Buffer.byteLength(`\n${moreLine(entries.length)}`);
  let bytes = Buffer.byteLength(MEMORY_INDEX_PREFACE);
  for (const entry of entries) {
    const line = indexLine(entry, now);
    const next = bytes + Buffer.byteLength(`\n${line}`);
    const last = lines.length === entries.length;
    if (next + (last ? 0 : roomForFooter) > MEMORY_INDEX_MAX_BYTES) {
      break;
    }
    lines.push(line);
    ids.push(entry.id);
    bytes = next;
  }
  const left = entries.length - ids.length;
  if (left > 0) {
    lines.push(moreLine(left));
  }
  return { text: lines.join('\n'), ids };
}

/**
 * An FTS5 query matching any one of a first message's words, or null when the
 * message has none worth searching for.
 */
export function indexMatchQuery(message: string): string | null {
  return anyTermMatchQuery(
    [...new Set(chatTextQueryTerms(message))].filter(
      (term) => term.length >= MATCH_TERM_MIN_CHARS,
    ),
    MEMORY_INDEX_MATCH_TERMS,
  );
}

/**
 * The eligible entries with the ones `matchedIds` names first, in that order,
 * for as long as their index lines fit `MEMORY_INDEX_RELEVANT_MAX_BYTES`; every
 * other eligible entry keeps its place after them.
 */
export function relevantFirst(
  eligible: MemoryEntry[],
  matchedIds: readonly string[],
  now: Date,
): MemoryEntry[] {
  const byId = new Map(eligible.map((entry) => [entry.id, entry]));
  const picked = new Set<string>();
  const relevant: MemoryEntry[] = [];
  let bytes = 0;
  for (const id of matchedIds) {
    const entry = byId.get(id);
    if (entry === undefined || picked.has(id)) {
      continue;
    }
    const size = Buffer.byteLength(`\n${indexLine(entry, now)}`);
    if (bytes + size > MEMORY_INDEX_RELEVANT_MAX_BYTES) {
      continue;
    }
    bytes += size;
    picked.add(id);
    relevant.push(entry);
  }
  return [...relevant, ...eligible.filter((entry) => !picked.has(entry.id))];
}

/** The handles a stored memory index lists, one `- m12 [type] …` line each. */
export function indexHandlesOf(index: string): string[] {
  return [...index.matchAll(/^- (m\d+) \[/gm)].map((match) => match[1]!);
}

function indexLine(entry: MemoryEntry, now: Date): string {
  const scope =
    entry.teamSlug !== null
      ? 'team'
      : entry.projectId === null
        ? 'global'
        : 'project';
  const used =
    entry.lastUsedAt === null
      ? ''
      : `, used ${usedAgo(new Date(entry.lastUsedAt), now)}`;
  return `- ${entry.handle} [${entry.type}] ${shownTitle(entry.title)} (${scope}${used})`;
}

function usedAgo(at: Date, now: Date): string {
  const days = Math.floor((now.getTime() - at.getTime()) / DAY_MS);
  return days <= 0 ? 'today' : `${days}d ago`;
}

function moreLine(count: number): string {
  return `(+${count} more — ${HOST_MEMORY_SEARCH_TOOL})`;
}

/** The start of a body on one line, for a search hit. */
export function excerptOf(body: string): string {
  const flat = body.replace(/\s+/g, ' ').trim();
  return flat.length <= EXCERPT_CHARS
    ? flat
    : `${flat.slice(0, EXCERPT_CHARS - 1)}…`;
}

/** A note's text as the import compares it: trimmed title and body. */
export function importedText(title: string, body: string): string {
  return `${title.trim()}\0${body.trim()}`;
}

/** {@link importedText} as a hash, which outlives the text of a purged entry. */
export function importedTextHash(title: string, body: string): string {
  return createHash('sha256').update(importedText(title, body)).digest('hex');
}
