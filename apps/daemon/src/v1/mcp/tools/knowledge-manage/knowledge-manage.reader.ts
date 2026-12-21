import { z } from 'zod';

import {
  KNOWLEDGE_HANDLE_MAX_CHARS,
  KNOWLEDGE_MANAGE_ACTIONS,
  KNOWLEDGE_MANAGE_MAX,
  KNOWLEDGE_PLACE_NAME_MAX_CHARS,
  type KnowledgeManageArgs,
} from '../../../knowledge/knowledge.types';
import type { ToolArgs } from '../../mcp.types';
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
        "move: to another place, keeping the same document. rename: a new handle in its place. archive: out of every agent's reach, restorable. restore: an archived document back. delete: for good (an active one is archived first). index: listed in every new chat's index. search_only: out of the index, still found by search.",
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

export function readKnowledgeManageArgs(
  args: Record<string, unknown>,
): ToolArgs<KnowledgeManageArgs> {
  const read = readToolArgs<KnowledgeManageArgs>(
    KnowledgeManageArgsSchema,
    args,
  );
  if (
    read.ok &&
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
