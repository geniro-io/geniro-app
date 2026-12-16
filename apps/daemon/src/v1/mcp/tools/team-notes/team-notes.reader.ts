import { z } from 'zod';

import {
  applyArgSynonyms,
  type ArgSynonyms,
  clampCount,
  leadWithCall,
  readCounts,
} from '../../../../utils/tool-arg-synonyms';
import {
  TEAM_NOTES_DEFAULT_LIMIT,
  TEAM_NOTES_MAX_LIMIT,
  TeamNoteKindSchema,
  type TeamNotesQuery,
  type TeamNotesReadOutcome,
} from '../../../agents/chat.types';
import type { HostSinkUnavailable } from '../../../agents/services/host-sink.broker';
import { randomFenceTag } from '../../../agents/utils/fence-tag';
import { readTeamNoteSubject } from '../../../agents/utils/team-note-subject';
import { fencedTeamNotes } from '../../../agents/utils/team-note-text';
import { readToolArgs } from '../tool-args';

export const TEAM_NOTES_SYNONYMS: ArgSynonyms = {
  after: 'since',
  about: 'subject',
};

const TEAM_NOTES_CALL =
  'call team_notes({}) for the notes you have not read, or team_notes({since: 0}) for every note.';

const TeamNotesArgsSchema = z
  .object({
    // One kind is read as a list of one: a model often sends the bare string.
    kind: z.union([TeamNoteKindSchema, z.array(TeamNoteKindSchema)]).optional(),
    author: z.string().trim().min(1).optional(),
    subject: z.string().trim().min(1).optional(),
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
    kind,
    author,
    subject,
    since,
    before,
    limit,
    include_superseded: includeSuperseded,
  } = read.query;
  const about = subject === undefined ? null : readTeamNoteSubject(subject, []);
  if (about !== null && 'error' in about) {
    return { error: leadWithCall(TEAM_NOTES_CALL, about.error) };
  }
  return {
    kinds: kind === undefined ? [] : Array.isArray(kind) ? kind : [kind],
    author: author ?? null,
    subject: about?.subject ?? null,
    since: since ?? null,
    before: before ?? null,
    limit: limit ?? TEAM_NOTES_DEFAULT_LIMIT,
    includeSuperseded: includeSuperseded ?? false,
    unreadOnly:
      kind === undefined &&
      author === undefined &&
      subject === undefined &&
      since === undefined &&
      before === undefined &&
      includeSuperseded === undefined,
  };
}

function readNotesArgs(args: Record<string, unknown>) {
  if (args.query !== undefined && args.query !== null) {
    return {
      ok: false as const,
      error:
        'team_notes has no word search — narrow it by subject, kind, author, since or before',
    };
  }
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
        : listHeader(outcome, query),
      ...fencedTeamNotes(outcome.notes, tag),
    );
  }
  if (outcome.unreadOnly && outcome.seenLeftOut > 0) {
    const left = outcome.seenLeftOut;
    lines.push(
      '',
      `${left} ${left === 1 ? 'note' : 'notes'} you were already shown or wrote ${left === 1 ? 'is' : 'are'} left out: call team_notes with since=0 to read every note.`,
    );
  }
  if (outcome.unread > 0) {
    lines.push(
      '',
      `${outcome.unread} ${outcome.unread === 1 ? 'note' : 'notes'} you have not read ${outcome.unread === 1 ? 'is' : 'are'} outside this reply.`,
    );
  }
  return lines.join('\n');
}
