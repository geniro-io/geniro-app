import type { EntityManager } from '@mikro-orm/sqlite';
import { ConflictException, NotFoundException } from '@packages/common';

import type { KnowledgeItemWrite } from '../../knowledge/knowledge.types';
import type { KnowledgeService } from '../../knowledge/services/knowledge.service';
import {
  KNOWLEDGE_ITEM_KINDS,
  RECOMMENDATION_ID_PREFIX,
  type RecommendationApply,
  RecommendationApplySchema,
  type RecommendationChoices,
  type RecommendationItem,
  RecommendationMarksSchema,
  type RecommendationsPayload,
  RecommendationsPayloadSchema,
} from '../chat.types';
import type { ItemDao } from '../dao/item.dao';

function fromLegacyTarget(item: unknown): unknown {
  return item !== null &&
    typeof item === 'object' &&
    (item as { target?: unknown }).target === 'workflow'
    ? { ...item, target: 'team' }
    : item;
}

/**
 * A `recommendations` payload read against today's schema. A card filed before
 * the rename names its source and its team items' target `workflow` and
 * carries its figures as `workflowStats`.
 */
export function parseRecommendationsPayload(
  raw: unknown,
): ReturnType<typeof RecommendationsPayloadSchema.safeParse> {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    return RecommendationsPayloadSchema.safeParse(raw);
  }
  const { workflowStats, ...card } = raw as Record<string, unknown>;
  return RecommendationsPayloadSchema.safeParse({
    ...card,
    ...(card.teamStats === undefined && workflowStats !== undefined
      ? { teamStats: workflowStats }
      : {}),
    sourceKind: card.sourceKind === 'workflow' ? 'team' : card.sourceKind,
    items: Array.isArray(card.items)
      ? card.items.map(fromLegacyTarget)
      : card.items,
  });
}

/** The `recommendations` card at `seq` in `runId`, or a refusal. */
export async function readCard(
  itemDao: ItemDao,
  runId: string,
  seq: number,
  em?: EntityManager,
): Promise<RecommendationsPayload> {
  const row = await itemDao.rowAtSeq(runId, seq, em);
  if (row === null || row.kind !== 'recommendations') {
    throw new NotFoundException(
      'RECOMMENDATIONS_NOT_FOUND',
      `no recommendations card at seq ${seq}`,
    );
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(row.payload);
  } catch {
    parsed = null;
  }
  const card = parseRecommendationsPayload(parsed);
  if (!card.success) {
    throw new ConflictException(
      'RECOMMENDATIONS_UNREADABLE',
      `the card at seq ${seq} cannot be read`,
    );
  }
  return card.data;
}

/** The Apply a user message's payload carries, or null. */
export function applyOf(payload: string): RecommendationApply | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(payload);
  } catch {
    return null;
  }
  const apply = RecommendationApplySchema.safeParse(
    (parsed as { apply?: unknown } | null)?.apply,
  );
  return apply.success ? apply.data : null;
}

/** Every Apply sent in a run, oldest first. */
export async function appliesOf(
  itemDao: ItemDao,
  runId: string,
  em?: EntityManager,
): Promise<RecommendationApply[]> {
  const rows = await itemDao.userMessagesInOrder(runId, em);
  return rows
    .map((row) => applyOf(row.payload))
    .filter((apply): apply is RecommendationApply => apply !== null);
}

/**
 * The newest Apply that authorises a write. A keep as report carries every id
 * of its card but selects nothing, so it neither authorises nor revokes.
 */
export function newestWritableApply(
  applies: readonly RecommendationApply[],
): RecommendationApply | undefined {
  return applies.findLast((apply) => apply.action !== 'report');
}

/** The card the newest writing Apply selected from, with the options picked on it; null for none, or one that cannot be read. */
export async function appliedCardOf(
  itemDao: ItemDao,
  runId: string,
  em?: EntityManager,
): Promise<{
  card: RecommendationsPayload;
  choices: RecommendationChoices;
} | null> {
  const apply = newestWritableApply(await appliesOf(itemDao, runId, em));
  if (apply === undefined) {
    return null;
  }
  const card = await readCard(itemDao, runId, apply.cardSeq, em).catch(
    () => null,
  );
  return card === null ? null : { card, choices: apply.choices ?? {} };
}

const WRITTEN_ITEMS = {
  team: {
    code: 'NOT_A_TEAM_ITEM',
    one: 'is not a team item',
    many: 'are not team items',
    only: 'only W- items change the team',
  },
  overlay: {
    code: 'NOT_AN_OVERLAY_ITEM',
    one: 'is not an overlay item',
    many: 'are not overlay items',
    only: "only O- items change a project's overlay",
  },
  project: {
    code: 'NOT_A_PROJECT_ITEM',
    one: 'is not a project item',
    many: 'are not project items',
    only: 'only P- items change project instructions',
  },
  knowledge: {
    code: 'NOT_A_KNOWLEDGE_ITEM',
    one: 'is not a knowledge item',
    many: 'are not knowledge items',
    only: 'only K- items change knowledge',
  },
} as const;

/**
 * Why an analysis's write may not carry out `ids`: an id of another target,
 * none at all, or one the user did not select in the newest Apply. Null when
 * every id is the target's and selected there.
 */
export function unappliedRefusal(
  target: keyof typeof WRITTEN_ITEMS,
  ids: readonly string[],
  apply: RecommendationApply,
): { error: string; message: string } | null {
  const words = WRITTEN_ITEMS[target];
  const others = ids.filter(
    (id) => !id.startsWith(RECOMMENDATION_ID_PREFIX[target]),
  );
  if (others.length > 0) {
    return {
      error: words.code,
      message: `${others.join(', ')} ${others.length === 1 ? words.one : words.many} — ${words.only}`,
    };
  }
  const unselected = ids.filter((id) => !apply.ids.includes(id));
  if (ids.length === 0 || unselected.length > 0) {
    return {
      error: 'NOT_SELECTED',
      message:
        ids.length === 0
          ? 'name the recommendation ids this change carries out'
          : `${unselected.join(', ')} ${unselected.length === 1 ? 'was' : 'were'} not selected in the latest Apply (${apply.ids.join(', ')})`,
    };
  }
  return null;
}

/** A knowledge item as the store writes it, or null for any other item. */
export function knowledgeWriteOf(
  item: Pick<
    RecommendationItem,
    'kind' | 'target' | 'document' | 'change' | 'title'
  >,
): KnowledgeItemWrite | null {
  const kind = KNOWLEDGE_ITEM_KINDS.find((entry) => entry === item.kind);
  if (
    item.target !== 'knowledge' ||
    item.document === undefined ||
    item.change === undefined ||
    kind === undefined
  ) {
    return null;
  }
  return { ...item.document, kind, body: item.change, reason: item.title };
}

/** The ids of the card at `cardSeq` whose newest mark says applied. */
export async function appliedMarksOf(
  itemDao: ItemDao,
  runId: string,
  cardSeq: number,
  em?: EntityManager,
): Promise<Set<string>> {
  const marks = await newestMarksOf(itemDao, runId, cardSeq, em);
  return new Set(
    [...marks].flatMap(([id, status]) => (status === 'applied' ? [id] : [])),
  );
}

/** Each marked id of the card at `cardSeq` with its newest status. */
async function newestMarksOf(
  itemDao: ItemDao,
  runId: string,
  cardSeq: number,
  em?: EntityManager,
): Promise<Map<string, string>> {
  const newest = new Map<string, string>();
  for (const row of await itemDao.recommendationOutcomeRows(runId, em)) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(row.payload);
    } catch {
      parsed = null;
    }
    const marks = RecommendationMarksSchema.safeParse(parsed);
    if (!marks.success || marks.data.cardSeq !== cardSeq) {
      continue;
    }
    for (const outcome of marks.data.outcomes) {
      newest.set(outcome.id, outcome.status);
    }
  }
  return newest;
}

/** Whether every item an Apply took from the card at `cardSeq` has a mark. */
export async function everySelectedMarked(
  itemDao: ItemDao,
  runId: string,
  cardSeq: number,
  em?: EntityManager,
): Promise<boolean> {
  const apply = (await appliesOf(itemDao, runId, em))
    .filter((entry) => entry.cardSeq === cardSeq)
    .at(-1);
  if (apply === undefined) {
    return false;
  }
  const marks = await newestMarksOf(itemDao, runId, cardSeq, em);
  return apply.ids.every((id) => marks.has(id));
}

/** How a W- item's save checks that the rule it takes out of the team stands in its new place. */
export interface MovedRuleCheck {
  /** Whose save this is: an analysis's `save_team_change`, or a builder chat's `propose_team` card. */
  caller: 'analysis' | 'builder';
  /** The recommendation ids a chat's writes logged under one card. */
  written(chatRunId: string, cardSeq: number): Promise<ReadonlySet<string>>;
  /** Whether the item's `change` stands now in its project's instructions, or in the team's overlay there. */
  holds(
    item: RecommendationsPayload['items'][number],
    teamSlug: string | null,
  ): Promise<boolean>;
}

/**
 * Why `ids` may not be written yet: text leaves its source only once the
 * document it moves to is written, so it is never in neither place. A retire
 * goes the other way round (`KnowledgeItemsService`). A rule moving out of
 * the team into a project is `ruleMoveRefusal`'s.
 */
export async function moveOrderRefusal(
  itemDao: ItemDao,
  runId: string,
  apply: Pick<RecommendationApply, 'cardSeq'> &
    Partial<Pick<RecommendationApply, 'ids'>>,
  ids: readonly string[],
  em?: EntityManager,
  knowledge?: Pick<KnowledgeService, 'destinationAvailable'>,
): Promise<{ error: string; message: string } | null> {
  let card: RecommendationsPayload;
  try {
    card = await readCard(itemDao, runId, apply.cardSeq, em);
  } catch {
    if (apply.ids && !apply.ids.some((id) => id.startsWith('K-'))) {
      return null;
    }
    return {
      error: 'RECOMMENDATIONS_NOT_FOUND',
      message: 'Cannot verify the recommendation. Keep the source text.',
    };
  }
  const partners = card.items.filter(
    (item) => item.movesWith !== undefined && ids.includes(item.movesWith),
  );
  const documents = partners.filter(
    (item) => item.target === 'knowledge' && item.kind !== 'retire',
  );
  if (documents.length === 0) {
    return null;
  }
  const applied = await appliedMarksOf(itemDao, runId, apply.cardSeq, em);
  const waiting = documents.find((item) => !applied.has(item.id));
  if (waiting === undefined) {
    for (const doc of documents) {
      const source = card.items.find((item) => item.id === doc.movesWith);
      const write = knowledgeWriteOf(doc);
      if (!source || !write || !knowledge) {
        return {
          error: 'MOVE_DOCUMENT_UNAVAILABLE',
          message: 'Cannot verify the destination. Keep the source text.',
        };
      }
      const reader = {
        projectId:
          source.target === 'project' || source.target === 'overlay'
            ? source.location
            : null,
        teamSlug:
          source.target === 'team' || source.target === 'overlay'
            ? (card.team?.slug ?? null)
            : null,
      };
      if (!(await knowledge.destinationAvailable(write, reader))) {
        return {
          error: 'MOVE_DOCUMENT_UNAVAILABLE',
          message:
            doc.id +
            ' is missing, changed or outside the intended audience. Keep the source text and check the document again.',
        };
      }
    }
    return null;
  }
  return {
    error: 'MOVE_DOCUMENT_FIRST',
    message: `${waiting.movesWith} moves text into ${waiting.id}: write that document with knowledge_save and mark it applied first, so the text is never in neither place`,
  };
}

/**
 * Why a W- item in `ids` may not take its rule out of the team yet: the
 * project or overlay item that adds it (its `movesWith` names the W- item)
 * must hold its text there first, so the rule is never in neither place.
 * `ids` carrying both halves write them at once and are checked where the
 * card is raised. A mark or a log row alone proves no text; they only tell
 * which way on the refusal names.
 */
export async function ruleMoveRefusal(
  itemDao: ItemDao,
  runId: string,
  apply: Pick<RecommendationApply, 'cardSeq'> &
    Partial<Pick<RecommendationApply, 'ids'>>,
  ids: readonly string[],
  em: EntityManager | undefined,
  ruleMoves: MovedRuleCheck,
): Promise<{ error: string; message: string } | null> {
  if (!ids.some((id) => id.startsWith('W-'))) {
    return null;
  }
  let card: RecommendationsPayload;
  try {
    card = await readCard(itemDao, runId, apply.cardSeq, em);
  } catch {
    if (apply.ids && !apply.ids.some((id) => /^[PO]-/.test(id))) {
      return null;
    }
    return {
      error: 'RECOMMENDATIONS_NOT_FOUND',
      message: 'Cannot verify the recommendation. Keep the source text.',
    };
  }
  const destinations = card.items.filter(
    (item) =>
      (item.target === 'project' || item.target === 'overlay') &&
      item.movesWith !== undefined &&
      ids.includes(item.movesWith) &&
      !ids.includes(item.id),
  );
  let recorded: ReadonlySet<string> | null = null;
  for (const item of destinations) {
    if (await ruleMoves.holds(item, card.team?.slug ?? null)) {
      continue;
    }
    recorded ??= await recordedHalves(
      itemDao,
      runId,
      apply.cardSeq,
      em,
      ruleMoves,
    );
    return ruleMoveWords(item, recorded.has(item.id), ruleMoves.caller);
  }
  return null;
}

async function recordedHalves(
  itemDao: ItemDao,
  runId: string,
  cardSeq: number,
  em: EntityManager | undefined,
  ruleMoves: MovedRuleCheck,
): Promise<ReadonlySet<string>> {
  const [written, applied] = await Promise.all([
    ruleMoves.written(runId, cardSeq),
    appliedMarksOf(itemDao, runId, cardSeq, em),
  ]);
  return new Set([...written, ...applied]);
}

function ruleMoveWords(
  item: RecommendationsPayload['items'][number],
  recorded: boolean,
  caller: MovedRuleCheck['caller'],
): { error: string; message: string } {
  const w = item.movesWith!;
  const p = item.id;
  const holder =
    item.target === 'project'
      ? "the project's instructions do not hold"
      : "the project's overlay does not hold";
  if (!recorded) {
    return {
      error: 'MOVE_RULE_FIRST',
      message:
        caller === 'analysis'
          ? `${w} takes a rule out of the team that ${p} adds, and ${holder} ${p}'s text yet, so nothing was saved and the rule stays in the team. Write ${p} first and mark it applied once the user approves it, then save ${w} in a call of its own. If ${p} failed or was declined, mark ${w} skipped.`
          : `${w} takes a rule out of the team that ${p} adds, and ${holder} ${p}'s text yet, so the rule stays in the team. Name both in recommendation_ids on one propose_team card: its approval writes ${p} first and then ${w}. If ${p} cannot be written, mark ${w} skipped.`,
    };
  }
  return {
    error: 'MOVE_RULE_TEXT_MISSING',
    message:
      caller === 'analysis'
        ? `${w} takes a rule out of the team that ${p} adds, and ${p} is marked applied, but ${holder} its text, so nothing was saved and the rule stays in the team. Write ${p} again with its \`change\` in it word for word, then save ${w} once the user approves that. If they decline it, mark ${w} skipped and tell the user the team keeps the rule.`
        : `${w} takes a rule out of the team that ${p} adds, and ${p} is marked applied, but ${holder} its text, so the rule stays in the team. Name both in recommendation_ids on one propose_team card and send ${p}'s \`change\` word for word in what the card writes there: its approval writes ${p} first and then ${w}.`,
  };
}
