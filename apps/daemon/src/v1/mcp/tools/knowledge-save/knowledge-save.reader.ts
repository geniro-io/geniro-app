import { z } from 'zod';

import { RecommendationIdSchema } from '../../../agents/chat.types';
import type { KnowledgeItemAnswer } from '../../../agents/services/knowledge-items.service';
import {
  KNOWLEDGE_BODY_MAX_BYTES,
  KNOWLEDGE_EDITS_MAX,
  KNOWLEDGE_HANDLE_MAX_CHARS,
  KNOWLEDGE_PLACE_LEVELS,
  KNOWLEDGE_REASON_MAX_CHARS,
  KNOWLEDGE_TITLE_MAX_CHARS,
  KNOWLEDGE_WHEN_MAX_CHARS,
  type KnowledgeHeadDto,
  type KnowledgeSaveOutcome,
} from '../../../knowledge/knowledge.types';
import { knowledgePlaceWords } from '../../../knowledge/utils/knowledge-text';
import type { ToolArgs } from '../../mcp.types';
import { knowledgeIdMark } from '../knowledge-mcp-tool';
import { readToolArgs } from '../tool-args';

const LONGEST_TEXT = KNOWLEDGE_BODY_MAX_BYTES * 4;

export const KnowledgeSaveArgsSchema = z
  .object({
    handle: z
      .string()
      .trim()
      .min(1)
      .max(KNOWLEDGE_HANDLE_MAX_CHARS * 4)
      .optional()
      .describe('The document to change; leave it out to create one.'),
    rev: z
      .number()
      .int()
      .min(0)
      .optional()
      .describe('The revision you read; required with handle.'),
    title: z
      .string()
      .max(KNOWLEDGE_TITLE_MAX_CHARS * 4)
      .optional()
      .describe('Required to create.'),
    whenToRead: z
      .string()
      .max(KNOWLEDGE_WHEN_MAX_CHARS * 4)
      .optional()
      .describe('One line saying when the document helps. Required to create.'),
    body: z
      .string()
      .max(LONGEST_TEXT)
      .optional()
      .describe('The Markdown text of a new document. Never with handle.'),
    edits: z
      .array(
        z
          .object({
            find: z
              .string()
              .min(1)
              .max(LONGEST_TEXT)
              .describe('Text that appears exactly once.'),
            replace: z.string().max(LONGEST_TEXT).describe('What replaces it.'),
          })
          .strict(),
      )
      .max(KNOWLEDGE_EDITS_MAX)
      .optional()
      .describe(
        'With handle: replacements made in order. One find that is missing or repeated refuses them all.',
      ),
    place: z
      .enum(KNOWLEDGE_PLACE_LEVELS)
      .optional()
      .describe(
        "Who reads a new document: `project` — whoever works in this run's project; `team` — this run's team in every project; `global` — every agent everywhere. Required to create; never with handle: knowledge_manage moves an existing document.",
      ),
    reason: z
      .string()
      .min(1)
      .max(KNOWLEDGE_REASON_MAX_CHARS * 4)
      .describe('Why, in one line; the user reads it when reviewing.'),
  })
  .strict();
export type KnowledgeSaveArgs = z.infer<typeof KnowledgeSaveArgsSchema>;

/** An analysis's call carrying out one item the user applied: the text is the card's. */
export const KnowledgeItemArgsSchema = z
  .object({
    item: RecommendationIdSchema.regex(
      /^K-/,
      'only K- items change knowledge',
    ).describe(
      'The K-n id of the applied item to carry out; nothing else goes with it',
    ),
  })
  .strict();

export function readKnowledgeItemArgs(
  args: Record<string, unknown>,
): ToolArgs<z.infer<typeof KnowledgeItemArgsSchema>> {
  return readToolArgs(KnowledgeItemArgsSchema, args);
}

/** What the agent reads back from carrying out a `K-` item. */
export function knowledgeItemResultText(
  id: string,
  answer: KnowledgeItemAnswer,
): string {
  switch (answer.kind) {
    case 'item-refused':
      return `${answer.code}: ${answer.reason}`;
    case 'archived':
      return `Archived \`${answer.document.handle}\` for ${id}, as the user applied it. Mark ${id} now.`;
    case 'applied':
      return `Saved \`${answer.document.handle}\` at rev ${answer.document.rev} for ${id}, as the user applied it. Mark ${id} now.`;
    default:
      return knowledgeSaveResultText(answer);
  }
}

export function readKnowledgeSaveArgs(
  args: Record<string, unknown>,
): ToolArgs<KnowledgeSaveArgs> {
  if ('fromVersion' in args) {
    return {
      ok: false,
      error:
        'knowledge_save no longer brings back an earlier version: call knowledge_manage with action restore_version, the handle and version, and the user confirms it on a card',
    };
  }
  const read = readToolArgs(KnowledgeSaveArgsSchema, args);
  if (!read.ok) {
    return read;
  }
  const { handle, place, edits, rev } = read.query;
  if (handle !== undefined && place !== undefined) {
    return { ok: false, error: 'place only files a new document' };
  }
  if (handle === undefined && (edits !== undefined || rev !== undefined)) {
    return { ok: false, error: 'edits and rev go with handle' };
  }
  return read;
}

/** One line per live document with the new one's title, so two alike are told apart or one is kept. */
function sameTitleLines(alike: readonly KnowledgeHeadDto[]): string {
  return alike
    .map(
      (document) =>
        `\n\`${document.handle}\` (${knowledgePlaceWords(document.place)}) has the same title: if both describe the same thing, tell the user which one to keep; if not, say in each whenToRead how they differ.`,
    )
    .join('');
}

/** Where a save that named a place landed, at which revision and how it stands. */
function savedWhere(
  outcome: Extract<KnowledgeSaveOutcome, { kind: 'applied' | 'proposed' }>,
): string {
  const { place, rev } = outcome.document;
  const standing =
    outcome.kind === 'applied'
      ? `rev ${rev}, active, unreviewed`
      : outcome.created
        ? `rev ${rev}, proposed`
        : `still at rev ${rev}, the change proposed`;
  return `\nPlace: ${knowledgePlaceWords(place)}. Document: \`${outcome.document.handle}\`, ${standing}.`;
}

/**
 * What the agent reads back; a call that named a place is also told where the
 * document stands.
 *
 * TWIN PARSER: `saveReadingOf` in `apps/ui/src/renderer/chats/knowledge-tool-row.tsx`
 * reads this text for the transcript row; reword it there too.
 */
export function knowledgeSaveResultText(
  outcome: KnowledgeSaveOutcome,
  elsewhere = false,
): string {
  const filed = outcome.kind === 'applied' || outcome.kind === 'proposed';
  const where = elsewhere && filed ? savedWhere(outcome) : '';
  const alike = filed ? sameTitleLines(outcome.sameTitle ?? []) : '';
  const mark =
    'document' in outcome
      ? `\nDocument ${knowledgeIdMark(outcome.document.id)}.`
      : '';
  switch (outcome.kind) {
    case 'applied':
      return `Saved \`${outcome.document.handle}\` at rev ${outcome.document.rev}. Agents read it now, marked unreviewed.${mark}${where}${alike}`;
    case 'proposed':
      return `Proposed ${outcome.created ? `a new document \`${outcome.document.handle}\`` : `a change to \`${outcome.document.handle}\``}: it waits for the user's review on the Knowledge page. No agent sees it until they approve, and nothing has changed yet.${mark}${where}${alike}`;
    case 'existing':
      return outcome.document.status === 'proposed'
        ? `Already proposed: \`${outcome.document.handle}\` (rev ${outcome.document.rev}, ${knowledgePlaceWords(outcome.document.place)}) holds this text and waits for the user's review on the Knowledge page. Nothing new was written. Until they approve it no agent can read or change it: name it in no instruction yet, and tell the user it waits for them.${mark}`
        : `Already saved: \`${outcome.document.handle}\` (rev ${outcome.document.rev}, ${knowledgePlaceWords(outcome.document.place)}) holds this text. Nothing new was written; use that handle.${mark}`;
    case 'pending':
      return `Already proposed: the same change to \`${outcome.document.handle}\` waits for the user's review. Nothing new was written.${mark}`;
    case 'duplicate':
      return `Not saved: \`${outcome.document.handle}\` in ${knowledgePlaceWords(outcome.document.place)} (rev ${outcome.document.rev}) already holds this text, and the readers you named see it. To add what differs for them, save only the difference and name \`${outcome.document.handle}\` in it.`;
    case 'moveInstead':
      return `Not saved: \`${outcome.document.handle}\` in ${knowledgePlaceWords(outcome.document.place)} (rev ${outcome.document.rev}) already holds this text. Nothing was written. A document moves with knowledge_manage, never by a copy: if the user wants it in ${knowledgePlaceWords(outcome.target)}, call knowledge_manage with action move and to "${outcome.target}" for \`${outcome.document.handle}\`; the user approves the move on its card.`;
    case 'stale':
      return `Not saved: \`${outcome.current.handle}\` is at rev ${outcome.current.rev} now. Read it again and redo your edits against that text.`;
    case 'refused':
      return `${outcome.code}: ${outcome.reason}`;
  }
}
