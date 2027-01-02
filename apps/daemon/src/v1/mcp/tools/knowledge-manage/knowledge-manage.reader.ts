import { z } from 'zod';

import { hasHiddenText } from '../../../agents/utils/hidden-text';
import {
  KNOWLEDGE_HANDLE_MAX_CHARS,
  KNOWLEDGE_MANAGE_ACTIONS,
  KNOWLEDGE_MANAGE_MAX,
  KNOWLEDGE_PLACE_NAME_MAX_CHARS,
  type KnowledgeManageArgs,
} from '../../../knowledge/knowledge.types';
import type { ToolArgs } from '../../mcp.types';
import { reasonField as proposalTextField } from '../propose-team/propose-team.reader';
import { readToolArgs } from '../tool-args';

const HandleSchema = z
  .string()
  .trim()
  .min(1)
  .max(KNOWLEDGE_HANDLE_MAX_CHARS * 4);

/** `knowledge_manage`'s arguments, read strictly. */
export const KnowledgeManageArgsSchema = z
  .object({
    action: z
      .enum(KNOWLEDGE_MANAGE_ACTIONS)
      .describe(
        "move: to another place, keeping the same document. rename: a new handle in its place. archive: out of every agent's reach, restorable. restore: an archived document back. delete: for good (an active one is archived first). index: listed in every new chat's index. search_only: out of the index, still found by search. restore_version: one active document's text becomes that of an earlier applied version (with version).",
      ),
    documents: z
      .array(
        z
          .object({
            handle: HandleSchema.describe(
              'The document, by the handle knowledge_search or knowledge_read named.',
            ),
            rev: z
              .number()
              .int()
              .min(0)
              .optional()
              .describe(
                'The rev you read it at; a document that moved past it is refused, so you act on what you read.',
              ),
            archived: z
              .boolean()
              .optional()
              .describe(
                'true: the archived document of this handle, as knowledge_search with status "archived" listed it, not an active one of the same handle. restore always takes the archived one.',
              ),
          })
          .strict(),
      )
      .min(1)
      .max(KNOWLEDGE_MANAGE_MAX)
      .describe(
        'The documents the step acts on, one card for all of them: every one takes it, or none does.',
      ),
    to: z
      .string()
      .trim()
      .max(KNOWLEDGE_PLACE_NAME_MAX_CHARS + 10)
      .regex(/^(global|team:.+|project:.+)$/)
      .optional()
      .describe(
        'move only: where to — "global", "team:<slug>" (the slug read_teams names) or "project:<id>" (the id list_projects names).',
      ),
    handle: HandleSchema.optional().describe(
      'rename, or a move of one document whose handle is taken there: the new handle. References that name the old one stop working, as the card says.',
    ),
    version: z
      .number()
      .int()
      .min(1)
      .optional()
      .describe(
        'restore_version only: the rev of the applied version to bring back, as knowledge_read with history lists it.',
      ),
    reason: proposalTextField
      .trim()
      .min(1)
      .describe(
        'Why, for the card, in the language the user writes in: one or two sentences on what you found that makes the step right. Say what is true of the document, never what happened in the chat ("stage closed").',
      ),
    replaced_by: z
      .string()
      .trim()
      .min(1)
      .max(1000)
      .refine(
        (named) => !hasHiddenText(named, false),
        'replaced_by must be one line of visible text',
      )
      .optional()
      .describe(
        'archive and delete only: what agents use instead — a file by its path, or another knowledge document by its handle. Leave it out when nothing replaces the document: the card then says so.',
      ),
    lost: proposalTextField
      .trim()
      .min(1)
      .optional()
      .describe(
        'archive and delete only, and required there: what the document holds that nothing else does, in the language the user writes in, or that nothing is lost and why. Compare the texts before you say so.',
      ),
    project: z
      .string()
      .trim()
      .min(1)
      .max(KNOWLEDGE_PLACE_NAME_MAX_CHARS)
      .optional()
      .describe(
        "Find the documents in another project: its `id`, as list_projects names it. Leave it out for this chat's own places.",
      ),
    team: z
      .string()
      .trim()
      .min(1)
      .max(KNOWLEDGE_PLACE_NAME_MAX_CHARS)
      .optional()
      .describe(
        "Find the documents in a team's knowledge: its slug, as read_teams names it. Leave it out for this chat's own places.",
      ),
  })
  .strict();

const TAKES_AWAY: readonly KnowledgeManageArgs['action'][] = [
  'archive',
  'delete',
];

export function readKnowledgeManageArgs(
  args: Record<string, unknown>,
): ToolArgs<KnowledgeManageArgs> {
  const given = readToolArgs(KnowledgeManageArgsSchema, args);
  if (!given.ok) {
    return given;
  }
  const { replaced_by: replacedBy, ...rest } = given.query;
  const read: ToolArgs<KnowledgeManageArgs> = {
    ok: true,
    query: { ...rest, ...(replacedBy === undefined ? {} : { replacedBy }) },
  };
  const takesAway = TAKES_AWAY.includes(read.query.action);
  if (takesAway && read.query.lost === undefined) {
    return {
      ok: false,
      error: `INVALID_ARGS: ${read.query.action} names in \`lost\` what of the document nothing else holds, or that nothing is lost: the card shows it`,
    };
  }
  if (!takesAway && (read.query.lost ?? replacedBy) !== undefined) {
    return {
      ok: false,
      error:
        'INVALID_ARGS: replaced_by and lost go with archive and delete; the other steps lose nothing',
    };
  }
  if (
    (read.query.version !== undefined) !==
    (read.query.action === 'restore_version')
  ) {
    return {
      ok: false,
      error:
        'INVALID_ARGS: version goes with restore_version, and restore_version names the version',
    };
  }
  if (
    read.query.action === 'restore_version' &&
    (read.query.documents.length !== 1 ||
      read.query.documents[0]?.archived === true)
  ) {
    return {
      ok: false,
      error:
        "INVALID_ARGS: restore_version takes one active document; an archived one's text is closed until restore brings it back",
    };
  }
  if (
    read.query.action === 'restore' &&
    read.query.documents.some((document) => document.archived === false)
  ) {
    return {
      ok: false,
      error:
        'INVALID_ARGS: restore takes archived documents; leave archived out or set it true',
    };
  }
  return read;
}
