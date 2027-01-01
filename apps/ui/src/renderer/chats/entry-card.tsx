import { memo, useContext } from 'react';

import { SurfaceCard } from './a2ui-surface';
import { ActionCard } from './action-card';
import { ArtifactCard } from './artifact-block';
import { BrowserScreenshotCard } from './browser-screenshot-card';
import { ChartCard } from './chart-block';
import { ComparisonCard } from './comparison-block';
import { DockedCardsContext } from './docked-cards-context';
import { GalleryCard } from './gallery-block';
import { LessonsBlock } from './lessons-block';
import { MetricsCard } from './metrics-block';
import { DockedRowAnchor } from './pinned-requests';
import { RecommendationsBlock } from './recommendations-block';
import { ScriptBlock } from './script-block';
import { TaskListCard } from './task-list';
import { TeamNotesRun } from './team-note-row';
import { ThreadAnswerCard } from './thread-answer-card';
import { ThreadStartCard } from './thread-start-card';
import { StartGroupsLayoutContext } from './thread-starts-payload';
import type { CardEntry } from './transcript-groups';
import type { TranscriptNodeMeta } from './transcript-payload';
import { StartedWorks } from './work-rows';
import { WorkflowCard } from './workflow-block';

/**
 * The ONE place a {@link CardEntry} becomes its card.
 *
 * Both transcript flows spelled the same seven-arm chain — the messenger frame
 * and the folded turn block — so a new card kind was two edits, and the missed
 * one rendered NOTHING rather than failing, which is the quietest way a row can
 * go missing. `isCardEntry` already made "is this a card?" one question for six
 * readers; this makes "which card is it?" one answer for the two that draw one.
 *
 * The switch carries no `default` AND the return type is annotated, and it
 * takes both for the compiler to keep this list in step with `CardEntry`. The
 * `default`-free switch alone does not: this project leaves `noImplicitReturns`
 * off, and a component may return `undefined`, so a missing arm compiles clean
 * and renders nothing. The annotation is what turns that into TS2366 — dropping
 * it silently restores the silent-absence failure this file exists to prevent.
 *
 * No sender frame anywhere here: each of these is something the agent handed
 * the app to DRAW rather than something it said, and the turn block around it
 * already names who was working.
 *
 * `memo` because this draws once per card row in a transcript that re-renders
 * at streamed-token rate.
 */
export const EntryCard = memo(function EntryCard({
  entry,
  nodes,
}: {
  entry: CardEntry;
  /** Team member names, for the members a script card's elements name. */
  nodes?: ReadonlyMap<string, TranscriptNodeMeta>;
}): React.JSX.Element | null {
  const docked = useContext(DockedCardsContext);
  const starts = useContext(StartGroupsLayoutContext);
  if (
    (entry.type === 'recommendations' || entry.type === 'lessons') &&
    docked.has(entry.id)
  ) {
    return <DockedRowAnchor />;
  }
  switch (entry.type) {
    case 'task-list':
      return <TaskListCard entry={entry} />;
    case 'recommendations':
      return <RecommendationsBlock entry={entry} />;
    case 'lessons':
      return <LessonsBlock entry={entry} />;
    case 'chart':
      return <ChartCard chart={entry.chart} memoryKey={`chart:${entry.id}`} />;
    case 'metrics':
      return <MetricsCard metrics={entry.metrics} />;
    case 'comparison':
      return <ComparisonCard comparison={entry.comparison} />;
    case 'gallery':
      return (
        <GalleryCard
          gallery={entry.gallery}
          memoryKey={`gallery:${entry.id}`}
        />
      );
    case 'surface':
      return <SurfaceCard row={entry.surface} />;
    case 'browser-screenshot':
      return (
        <BrowserScreenshotCard
          pair={entry.pair}
          closed={entry.closed}
          memoryKey={`browser-screenshot:${entry.id}`}
        />
      );
    case 'thread-start': {
      const groupId = starts.blocks.get(entry.pair.call.id);
      if (groupId !== undefined) {
        return <StartedWorks groupId={groupId} />;
      }
      return starts.members.has(entry.pair.call.id) ? null : (
        <ThreadStartCard pair={entry.pair} closed={entry.closed} />
      );
    }
    case 'thread-answer':
      return <ThreadAnswerCard pair={entry.pair} closed={entry.closed} />;
    case 'script': {
      const script = (
        <ScriptBlock
          pair={entry.pair}
          closed={entry.closed}
          memoryKey={`script:${entry.id}`}
          nodes={nodes}
          renderCard={(card) => <EntryCard entry={card} nodes={nodes} />}
        />
      );
      const groupIds = (entry.pair.scriptCalls ?? []).flatMap(
        ({ call }) => starts.blocks.get(call.id) ?? [],
      );
      return groupIds.length === 0 ? (
        script
      ) : (
        <div className="flex min-w-0 flex-col gap-[10px]">
          {script}
          {groupIds.map((groupId) => (
            <StartedWorks key={groupId} groupId={groupId} />
          ))}
        </div>
      );
    }
    case 'artifact':
      return (
        <ArtifactCard
          artifact={entry.artifact}
          latest={entry.latest}
          memoryKey={`artifact:${entry.id}`}
        />
      );
    case 'action':
      return <ActionCard entry={entry} />;
    case 'workflow':
      return <WorkflowCard entry={entry} />;
    case 'team-notes':
      return (
        <TeamNotesRun
          entry={entry}
          authorOf={(id) => (id === null ? null : (nodes?.get(id)?.name ?? id))}
        />
      );
  }
});
