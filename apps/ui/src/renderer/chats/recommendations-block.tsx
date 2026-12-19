import { useContext, useState } from 'react';

import {
  RecommendationsCard,
  type RecommendationsLook,
} from '../components/recommendations-card';
import { describeDaemonError } from '../daemon-api';
import { categoryToken } from '../stats/charts/chart-theme';
import { formatDuration, formatPercent } from '../stats/stats-format';
import { formatUsd } from './agent-activity';
import {
  RecommendationsApplyContext,
  RecommendationsKeepContext,
  RecommendationsMeasureContext,
  SystemRecommendationsApplyContext,
} from './recommendations-apply-context';
import { useThreadFlags } from './thread-ui-memory';
import type { RecommendationsEntry } from './transcript-groups';

const LOOK: RecommendationsLook = {
  formatMs: formatDuration,
  formatUsd,
  formatPercent,
  sinkColor: categoryToken,
};

/**
 * A `recommendations` row as its card: the transcript's view of the card
 * (what was applied, each item's outcome) plus the one press it takes.
 *
 * The selection is shown as sent from the moment the daemon accepts it, ahead
 * of the message row that records it reaching this window.
 */
export function RecommendationsBlock({
  entry,
}: {
  entry: RecommendationsEntry;
}): React.JSX.Element {
  const apply = useContext(RecommendationsApplyContext);
  const measure = useContext(RecommendationsMeasureContext);
  const keep = useContext(RecommendationsKeepContext);
  const systemApply = useContext(SystemRecommendationsApplyContext);
  const system = entry.card.sourceKind === 'system';
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState<string[] | null>(null);
  const [sentChoices, setSentChoices] = useState<Record<string, string>>({});
  const [keptHere, setKeptHere] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const allIds = entry.card.items.map((item) => item.id);
  const send = (
    press: Promise<unknown>,
    ids: string[],
    kept: boolean,
    choices: Record<string, string> = {},
  ): void => {
    setSending(true);
    setError(null);
    press
      .then(() => {
        setSent(ids);
        setSentChoices(choices);
        setKeptHere(kept);
      })
      .catch((err: unknown) => setError(describeDaemonError(err)))
      .finally(() => setSending(false));
  };
  const flags = useThreadFlags();
  const foldKey = (key: string): string => `recommendations:${entry.id}:${key}`;
  const choiceKey = (itemId: string, optionId: string): string =>
    foldKey(`choice:${itemId}:${optionId}`);
  const choices = Object.fromEntries(
    entry.card.items.flatMap((item) => {
      const option = item.options?.find(
        ({ id }) => flags.get(choiceKey(item.id, id)) === true,
      );
      return option === undefined ? [] : [[item.id, option.id]];
    }),
  );
  return (
    <RecommendationsCard
      look={LOOK}
      selection={{
        picked: entry.card.items
          .map((item) => item.id)
          .filter((id) => flags.get(foldKey(`pick:${id}`)) ?? false),
        setPicked: (ids) => {
          for (const item of entry.card.items) {
            flags.set(foldKey(`pick:${item.id}`), ids.includes(item.id));
          }
        },
        choices,
        setChoice: (itemId, optionId) => {
          const item = entry.card.items.find((each) => each.id === itemId);
          for (const { id } of item?.options ?? []) {
            flags.set(choiceKey(itemId, id), id === optionId);
          }
        },
      }}
      instructionReview={entry.card.instructionReview}
      measure={
        measure === null
          ? null
          : (ids, picks) => measure(entry.runId, entry.seq, ids, picks)
      }
      appliedChoices={
        entry.applied === null ? sentChoices : entry.appliedChoices
      }
      folds={{
        isOpen: (key) => flags.get(foldKey(key)) ?? false,
        toggle: (key) =>
          flags.set(foldKey(key), !(flags.get(foldKey(key)) ?? false)),
      }}
      summary={entry.card.summary}
      timing={entry.card.timing}
      teamStats={entry.card.teamStats}
      notFolded={entry.card.notFolded}
      hotspots={entry.card.hotspots}
      members={entry.card.members}
      team={entry.card.sourceKind === 'team'}
      items={entry.card.items}
      applied={entry.applied ?? sent}
      keptAsReport={
        entry.applied === null ? keptHere : entry.appliedAction === 'report'
      }
      outcomes={entry.outcomes}
      sending={sending}
      error={error}
      onDismissError={() => setError(null)}
      actions={
        !system || systemApply === null
          ? undefined
          : {
              projects: systemApply.projects,
              onAction: (action, ids, projectId) => {
                const sentIds =
                  action === 'report'
                    ? entry.card.items.map((item) => item.id)
                    : ids;
                setSending(true);
                setError(null);
                systemApply
                  .apply(entry.runId, entry.seq, action, ids, projectId)
                  .then(({ recorded }) => {
                    if (recorded) {
                      setSent(sentIds);
                      setKeptHere(action === 'report');
                    }
                  })
                  .catch((err: unknown) => setError(describeDaemonError(err)))
                  .finally(() => setSending(false));
              },
            }
      }
      onApply={
        apply === null || system
          ? undefined
          : (ids, picks) =>
              send(apply(entry.runId, entry.seq, ids, picks), ids, false, picks)
      }
      onKeep={
        keep === null || system || allIds.length === 0
          ? undefined
          : () => send(keep(entry.runId, entry.seq), allIds, true)
      }
    />
  );
}
