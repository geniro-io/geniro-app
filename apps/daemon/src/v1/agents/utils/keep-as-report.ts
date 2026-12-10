import type {
  ItemWire,
  RecommendationMarks,
  RecommendationsPayload,
  SystemRecommendationApply,
} from '../chat.types';
import type { ChatService } from '../services/chat.service';

export const KEPT_AS_REPORT = 'Kept as report';

type Rows = Pick<ChatService, 'recordAnalysisRow' | 'recordApply'>;

/** Writes the `recommendation_outcome` row for `outcomes` of the card at `cardSeq`. */
export async function recordCardMarks(
  chats: Pick<ChatService, 'recordAnalysisRow'>,
  runId: string,
  cardSeq: number,
  outcomes: readonly {
    id: string;
    status: RecommendationMarks['outcomes'][number]['status'];
    reason?: string;
  }[],
): Promise<void> {
  const marks: RecommendationMarks = {
    cardSeq,
    outcomes: outcomes.map((outcome) => ({
      id: outcome.id,
      status: outcome.status,
      ...(outcome.reason === undefined
        ? {}
        : { note: outcome.reason.slice(0, 600) }),
    })),
  };
  await chats.recordAnalysisRow(runId, 'recommendation_outcome', marks);
}

/**
 * Keep a card as a report: every item marked skipped, then an Apply row that
 * names every id with `action: 'report'`. No turn is started.
 */
export async function keepCardAsReport(
  chats: Rows,
  runId: string,
  cardSeq: number,
  card: RecommendationsPayload,
  systemFields: Partial<
    Pick<SystemRecommendationApply, 'projectId' | 'filed'>
  > = {},
): Promise<{
  apply: ItemWire;
  ids: string[];
  outcomes: { id: string; status: 'skipped'; reason: string }[];
}> {
  const ids = card.items.map((item) => item.id);
  const outcomes = ids.map((id) => ({
    id,
    status: 'skipped' as const,
    reason: KEPT_AS_REPORT,
  }));
  if (outcomes.length > 0) {
    await recordCardMarks(chats, runId, cardSeq, outcomes);
  }
  const apply = await chats.recordApply(runId, KEPT_AS_REPORT, {
    cardSeq,
    ids,
    action: 'report',
    ...systemFields,
  });
  return { apply, ids, outcomes };
}
