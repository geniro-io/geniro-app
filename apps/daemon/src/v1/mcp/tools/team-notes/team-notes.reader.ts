import { z } from 'zod';

import {
  applyArgSynonyms,
  type ArgSynonyms,
  clampCount,
  countFromText,
  leadWithCall,
  readCounts,
} from '../../../../utils/tool-arg-synonyms';
import {
  TEAM_NOTES_DEFAULT_LIMIT,
  TEAM_NOTES_MAX_LIMIT,
  TEAM_NOTES_QUERY_MAX_CHARS,
  TeamNoteKindSchema,
  type TeamNotesQuery,
  type TeamNotesReadOutcome,
} from '../../../agents/chat.types';
import type { HostSinkUnavailable } from '../../../agents/services/host-sink.broker';
import { textPieces } from '../../../agents/utils/chat-text-query';
import { randomFenceTag } from '../../../agents/utils/fence-tag';
import { readTeamNoteSubject } from '../../../agents/utils/team-note-subject';
import { fencedTeamNotes } from '../../../agents/utils/team-note-text';
import { readToolArgs } from '../tool-args';

export const TEAM_NOTES_SYNONYMS: ArgSynonyms = {
  after: 'since',
  about: 'subject',
  q: 'query',
  search: 'query',
  text: 'query',
};

const TEAM_NOTES_CALL =
  'call team_notes({}) for the notes you have not read, team_notes({query: "…"}) to search them, or team_notes({since: 0}) for every note.';

const TeamNotesArgsSchema = z
  .object({
    ids: z
      .array(z.preprocess(countFromText, z.number().int().min(1)))
      .min(1)
      .max(TEAM_NOTES_MAX_LIMIT)
      .optional(),
    // One kind is read as a list of one: a model often sends the bare string.
    kind: z.union([TeamNoteKindSchema, z.array(TeamNoteKindSchema)]).optional(),
    author: z.string().trim().min(1).optional(),
    subject: z.string().trim().min(1).optional(),
    query: z.string().trim().min(1).max(TEAM_NOTES_QUERY_MAX_CHARS).optional(),
    since: z.number().int().min(0).optional(),
    before: z.number().int().min(1).optional(),
    limit: z.number().int().min(1).max(TEAM_NOTES_MAX_LIMIT).optional(),
    include_superseded: z.boolean().optional(),
  })
  .strict();

/** The call's arguments, or what is wrong with them. Never throws. */
export function readTeamNotes(
  args: Record<string, unknown>,
): TeamNotesQuery | { error: string } {
  const read = readNotesArgs(args);
  if (!read.ok) {
    return { error: leadWithCall(TEAM_NOTES_CALL, read.error) };
  }
  const {
    ids = [],
    kind,
    author,
    subject,
    query,
    since,
    before,
    limit,
    include_superseded: includeSuperseded,
  } = read.query;
  const about = subject === undefined ? null : readTeamNoteSubject(subject, []);
  if (about !== null && 'error' in about) {
    return { error: leadWithCall(TEAM_NOTES_CALL, about.error) };
  }
  if (query !== undefined && textPieces(query).length === 0) {
    return {
      error: leadWithCall(
        TEAM_NOTES_CALL,
        'query holds no letters or digits to look for',
      ),
    };
  }
  return {
    kinds: kind === undefined ? [] : Array.isArray(kind) ? kind : [kind],
    author: author ?? null,
    subject: about?.subject ?? null,
    query: query ?? null,
    since: since ?? null,
    before: before ?? null,
    limit: limit ?? Math.max(TEAM_NOTES_DEFAULT_LIMIT, ids.length),
    includeSuperseded: includeSuperseded ?? false,
    ids,
    unreadOnly:
      ids.length === 0 &&
      kind === undefined &&
      author === undefined &&
      subject === undefined &&
      query === undefined &&
      since === undefined &&
      before === undefined &&
      includeSuperseded === undefined,
  };
}

function readNotesArgs(args: Record<string, unknown>) {
  if (
    [args.page, args.offset].some(
      (value) => value !== undefined && value !== null,
    )
  ) {
    return {
      ok: false as const,
      error:
        'team_notes has no page or offset — read older notes with before, the note number the last reply names',
    };
  }
  const renamed = applyArgSynonyms(args, TEAM_NOTES_SYNONYMS);
  if (!renamed.ok) {
    return renamed;
  }
  const counted = readCounts(renamed.args, ['since', 'before', 'limit']);
  const notANumber = ['since', 'before'].find(
    (key) => typeof counted[key] === 'string',
  );
  if (notANumber !== undefined) {
    return {
      ok: false as const,
      error: `\`${notANumber}\` is a note number, not a time — send the number a note's header or the last reply names`,
    };
  }
  return readToolArgs(
    TeamNotesArgsSchema,
    clampCount(counted, 'limit', TEAM_NOTES_MAX_LIMIT),
  );
}

/** The call that reads the page after this one, with the filters of this read. */
function nextPageCall(
  query: TeamNotesQuery,
  nextBefore: number | null,
): string {
  const given = [
    query.ids.length === 0 ? null : `ids: ${JSON.stringify(query.ids)}`,
    query.since === null ? null : `since: ${query.since}`,
    query.kinds.length === 0 ? null : `kind: ${JSON.stringify(query.kinds)}`,
    query.author === null ? null : `author: ${JSON.stringify(query.author)}`,
    query.subject === null ? null : `subject: ${JSON.stringify(query.subject)}`,
    query.includeSuperseded ? 'include_superseded: true' : null,
    query.limit === TEAM_NOTES_DEFAULT_LIMIT ? null : `limit: ${query.limit}`,
    nextBefore === null ? null : `before: ${nextBefore}`,
  ].filter((argument) => argument !== null);
  return `team_notes({${given.join(', ')}})`;
}

function listHeader(
  outcome: TeamNotesReadOutcome,
  query: TeamNotesQuery,
): string {
  const rest =
    outcome.olderRemaining > 0 && outcome.nextBefore !== null
      ? `${outcome.olderRemaining} older ${outcome.olderRemaining === 1 ? 'note matches' : 'notes match'}. Next page (since and before are note numbers, not times): ${nextPageCall(query, outcome.nextBefore)}.`
      : 'That is every note that matches.';
  return `${outcome.notes.length} team ${outcome.notes.length === 1 ? 'note' : 'notes'}, newest first. ${rest}`;
}

const MATCHED_WORDS = {
  'every-word': 'every word of your query found',
  'any-word':
    'no note holds every word of your query, so these hold some of them',
  meaning:
    'no note holds a word of your query, so these are near it in meaning',
};

function searchHeader(outcome: TeamNotesReadOutcome): string {
  const count = outcome.notes.length;
  const rest =
    outcome.olderRemaining > 0
      ? ` ${outcome.olderRemaining} more ${outcome.olderRemaining === 1 ? 'matches' : 'match'} — add a word, a subject, a kind or an author to narrow it.`
      : '';
  return `${count} team ${count === 1 ? 'note' : 'notes'}, best match first: ${outcome.matched === null ? 'matched' : MATCHED_WORDS[outcome.matched]}.${rest}`;
}

/** What a filtered read matched and left out, with the call that shows it; null when nothing. */
function hiddenLine({ hidden }: TeamNotesReadOutcome): string | null {
  const parts = [
    ...(hidden.replaced > 0
      ? [`${hidden.replaced} replaced by a newer note`]
      : []),
    ...(hidden.settled > 0
      ? [
          `${hidden.settled} ${hidden.settled === 1 ? 'pointer' : 'pointers'} about a merged or closed pull request`,
        ]
      : []),
  ];
  return parts.length === 0
    ? null
    : `Left out: ${parts.join(' and ')} — add include_superseded: true to see ${hidden.replaced + hidden.settled === 1 ? 'it' : 'them'}.`;
}

/** The numbers asked for that no note was found under, once every page is shown. */
function missingLine(
  outcome: TeamNotesReadOutcome,
  query: TeamNotesQuery,
): string | null {
  if (outcome.olderRemaining > 0) {
    return null;
  }
  const shown = new Set(outcome.notes.map((entry) => entry.seq));
  const missing = query.ids.filter((id) => !shown.has(id));
  return missing.length === 0 || query.before !== null
    ? null
    : `No note found for number${missing.length === 1 ? '' : 's'} ${missing.join(', ')}.`;
}

function unreadHeader(
  outcome: TeamNotesReadOutcome,
  query: TeamNotesQuery,
): string {
  const rest =
    outcome.olderRemaining > 0
      ? `${outcome.olderRemaining} more unread. Next page: ${nextPageCall(query, null)}.`
      : 'That is every unread note.';
  return `${outcome.notes.length} unread team ${outcome.notes.length === 1 ? 'note' : 'notes'}, newest first. ${rest}`;
}

/**
 * The answer to a read. Each note's own words sit inside a tag this reply
 * mints, so a note cannot close it early and write a header of its own: only
 * the line above each tag — number, kind, author, time — is the app's.
 */
export function teamNotesResultText(
  outcome: TeamNotesReadOutcome | HostSinkUnavailable,
  query: TeamNotesQuery,
  tag = randomFenceTag('note'),
): string {
  if (outcome.status === 'unavailable') {
    return `Not read: ${outcome.reason}.`;
  }
  const lines: string[] = [];
  if (outcome.notes.length === 0) {
    lines.push(
      outcome.unreadOnly ? 'No unread team notes.' : 'No team notes match.',
    );
  } else {
    lines.push(
      outcome.unreadOnly
        ? unreadHeader(outcome, query)
        : query.query === null
          ? listHeader(outcome, query)
          : searchHeader(outcome),
      ...fencedTeamNotes(outcome.notes, tag),
    );
  }
  const missing = missingLine(outcome, query);
  if (missing !== null) {
    lines.push('', missing);
  }
  const hidden = outcome.unreadOnly ? null : hiddenLine(outcome);
  if (hidden !== null) {
    lines.push('', hidden);
  }
  if (outcome.unreadOnly && outcome.seenLeftOut > 0) {
    const left = outcome.seenLeftOut;
    lines.push(
      '',
      `${left} ${left === 1 ? 'note' : 'notes'} you were already shown or wrote ${left === 1 ? 'is' : 'are'} left out: call team_notes with since=0 to read every note.`,
    );
  }
  if (outcome.sheet !== null) {
    lines.push('', outcome.sheet);
  }
  if (outcome.unread > 0) {
    lines.push(
      '',
      `${outcome.unread} ${outcome.unread === 1 ? 'note' : 'notes'} you have not read ${outcome.unread === 1 ? 'is' : 'are'} outside this reply.`,
    );
  }
  return lines.join('\n');
}
