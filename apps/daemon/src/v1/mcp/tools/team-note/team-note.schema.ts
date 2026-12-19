import { withSynonymProperties } from '../../../../utils/tool-arg-synonyms';
import {
  TEAM_NOTE_MAX_CHARS,
  TeamNoteKindSchema,
} from '../../../agents/chat.types';
import {
  needsSubject,
  TEAM_NOTE_SUBJECT_EXAMPLES,
} from '../../../agents/utils/team-note-subject';
import type { McpToolIndexHint } from '../../mcp.types';
import {
  TEAM_NOTE_SYNONYMS,
  TEAM_NOTE_WRITE_ACTIONS,
} from './team-note.reader';

/**
 * The kinds that must name their subject, with a call that does, for
 * `execute`'s catalog: a note's text naming the thing is no key for the
 * pointer it replaces.
 */
export function teamNoteIndexHint(): McpToolIndexHint {
  const kinds = TeamNoteKindSchema.options.filter(needsSubject);
  const { pullRequest, ticket, typed } = TEAM_NOTE_SUBJECT_EXAMPLES;
  const call = (kind: string): string =>
    `{kind:"${kind}",subject:"${typed}",text:"…"}`;
  return {
    note: `kind ${kinds.map((kind) => `"${kind}"`).join(' or ')} needs subject (${pullRequest}, ${ticket} or type:name): ${call(kinds[0]!)}`,
  };
}

/** `team_note`'s arguments. */
export function teamNoteSchema(): Record<string, unknown> {
  return withSynonymProperties(
    {
      type: 'object',
      properties: {
        kind: {
          type: 'string',
          enum: [...TeamNoteKindSchema.options],
          description:
            'contract, decision, fact, pitfall or pointer — see the tool description.',
        },
        text: {
          type: 'string',
          description: `The note, standing alone for a reader without your context; at most ${TEAM_NOTE_MAX_CHARS} characters. Markdown renders.`,
        },
        subject: {
          type: 'string',
          description:
            'What the note is about: "pr:971" (or the pull request\'s URL), "ticket:ABC-12", or "type:name" for anything else ("stand:checkout-fix", "file:docs/api.md"). Required for a pointer.',
        },
        title: {
          type: 'string',
          description: "Optional heading, written as the note's first line.",
        },
        action: {
          type: 'string',
          enum: [...TEAM_NOTE_WRITE_ACTIONS],
          description:
            'Leave it out — team_note always writes; team_notes reads.',
        },
        supersedes: {
          type: 'integer',
          minimum: 1,
          description:
            'The number of an earlier note of this run that this one replaces.',
        },
      },
      required: ['kind', 'text'],
    },
    TEAM_NOTE_SYNONYMS,
  );
}
