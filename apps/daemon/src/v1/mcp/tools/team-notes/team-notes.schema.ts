import { withSynonymProperties } from '../../../../utils/tool-arg-synonyms';
import {
  TEAM_NOTES_DEFAULT_LIMIT,
  TEAM_NOTES_MAX_LIMIT,
  TEAM_NOTES_QUERY_MAX_CHARS,
  TeamNoteKindSchema,
} from '../../../agents/chat.types';
import { TEAM_NOTES_SYNONYMS } from './team-notes.reader';

/** `team_notes`' arguments — all optional. */
export function teamNotesSchema(): Record<string, unknown> {
  return withSynonymProperties(
    {
      type: 'object',
      properties: {
        ids: {
          type: 'array',
          items: { type: 'integer', minimum: 1 },
          minItems: 1,
          maxItems: TEAM_NOTES_MAX_LIMIT,
          description:
            'The notes with these note numbers, replaced ones included.',
        },
        kind: {
          type: 'array',
          items: { type: 'string', enum: [...TeamNoteKindSchema.options] },
          description: 'Only notes of these kinds.',
        },
        author: {
          type: 'string',
          description: 'Only notes by this agent — its name as you know it.',
        },
        subject: {
          type: 'string',
          description:
            'Only notes about this: "pr:971", "ticket:ABC-12" or "type:name". A note that names no subject still matches when its text names that pull request or ticket by number.',
        },
        query: {
          type: 'string',
          maxLength: TEAM_NOTES_QUERY_MAX_CHARS,
          description:
            'Words to look for in the notes: file names, commands, error text, names. A word matches from its start; the best match comes first.',
        },
        since: {
          type: 'integer',
          minimum: 0,
          description:
            'Only notes after this note number (a number from a note header, not a time). 0 reads every note, including the ones you were already shown.',
        },
        before: {
          type: 'integer',
          minimum: 1,
          description:
            'Only notes before this note number (not a time) — the value a reply hands back to fetch older ones.',
        },
        limit: {
          type: 'integer',
          minimum: 1,
          maximum: TEAM_NOTES_MAX_LIMIT,
          default: TEAM_NOTES_DEFAULT_LIMIT,
          description: `At most this many notes; more than ${TEAM_NOTES_MAX_LIMIT} reads ${TEAM_NOTES_MAX_LIMIT}.`,
        },
        include_superseded: {
          type: 'boolean',
          default: false,
          description:
            'Also show notes a later note replaced and pointers about a merged or closed pull request, marked as such.',
        },
      },
    },
    TEAM_NOTES_SYNONYMS,
  );
}
