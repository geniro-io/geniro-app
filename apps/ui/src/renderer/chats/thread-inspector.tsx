import {
  ChevronLeft,
  GitPullRequest,
  History,
  NotebookPen,
  Puzzle,
  UsersRound,
  X,
} from 'lucide-react';
import { type ComponentProps, useLayoutEffect, useRef, useState } from 'react';

import { StateGlyph } from '../components/state-mark';
import { TabStrip, type TabStripTab } from '../components/tab-strip';
import { Button } from '../components/ui/button';
import { PHONE_TOUCH_TILE_CLASS } from '../components/ui/touch-reach';
import { cn } from '../components/ui/utils';
import { useLatestCallback } from '../components/use-latest-callback';
import { AgentsTab, ThreadPullRequestsSection } from './agents-panel';
import { FailedReadsLine } from './failed-reads-line';
import { NotesBody } from './notes-dialog';
import { PluginBlocks } from './plugin-blocks';
import type { PluginNeed } from './plugin-body';
import { teamNoteCount } from './team-note-count';
import { TimelineTab } from './timeline-tab';
import type { FailedRead } from './use-run-daemon-read';

export type InspectorTab =
  'agents' | 'timeline' | 'pulls' | 'notes' | 'plugins';

/**
 * Where the inspector stands: beside the thread as a column of its own, or as
 * one full-screen page on a phone. It never lies over the thread.
 */
export type InspectorPlacement = 'column' | 'page';

const TABS: readonly TabStripTab<InspectorTab>[] = [
  { id: 'agents', label: 'Agents', icon: UsersRound },
  { id: 'timeline', label: 'Timeline', icon: History },
  { id: 'pulls', label: 'Pull requests', icon: GitPullRequest },
  { id: 'notes', label: 'Notes', icon: NotebookPen },
  { id: 'plugins', label: 'Plugins', icon: Puzzle },
];

export interface ThreadInspectorProps {
  tab: InspectorTab;
  onTabChange: (tab: InspectorTab) => void;
  placement: InspectorPlacement;
  /** The thread's title, drawn beside the page's back control on a phone. */
  title: string;
  /** The column's ×, the page's back. */
  onClose: () => void;
  agents: ComponentProps<typeof AgentsTab>;
  timeline: ComponentProps<typeof TimelineTab>;
  /** The thread's pull requests with their outcome history, in their own tab. */
  pullRequests: ComponentProps<typeof ThreadPullRequestsSection>;
  notes: ComponentProps<typeof NotesBody>;
  /** The lists of the thread the daemon could not be asked for. */
  failedReads?: readonly FailedRead[];
  /** The thread's plugin blocks, part by part; with none the Plugins tab is left out. */
  plugins: Omit<ComponentProps<typeof PluginBlocks>, 'onNeedChange'> & {
    /** The key of the plugin or the part to bring to the top of its tab, once. */
    reveal?: string | null;
    onRevealed?: () => void;
  };
}

const NO_FAILED_READS: readonly FailedRead[] = [];

interface PluginNeeds {
  review: number;
  failed: number;
}

function countNeeds(
  needs: Readonly<Record<string, PluginNeed>>,
  keys: readonly string[],
): PluginNeeds {
  let review = 0;
  let failed = 0;
  for (const key of keys) {
    if (needs[key] === 'review') {
      review += 1;
    } else if (needs[key] === 'failed') {
      failed += 1;
    }
  }
  return { review, failed };
}

function needWords({ review, failed }: PluginNeeds): string[] {
  return [
    ...(review > 0
      ? [`${review} ${review === 1 ? 'waits' : 'wait'} for review`]
      : []),
    ...(failed > 0 ? [`${failed} failed`] : []),
  ];
}

function pluginsTab(
  item: TabStripTab<InspectorTab>,
  count: number,
  needs: PluginNeeds,
): TabStripTab<InspectorTab> {
  const words = needWords(needs);
  return {
    ...item,
    count,
    title: [`Plugins · ${count}`, ...words].join(' · '),
    mark:
      needs.review === 0 ? undefined : (
        <>
          <StateGlyph data-slot="plugins-need" state="needs-you" />
          <span className="sr-only">{`, ${words.join(', ')}`}</span>
        </>
      ),
  };
}

/**
 * The strip's tabs. Past three they do not fit the 360px column with every
 * label, so the tabs not shown draw their glyph alone.
 */
function tabsFor(
  tab: InspectorTab,
  counts: Partial<Record<InspectorTab, number | string>>,
  /** Null with nothing to show in the Plugins tab. */
  pluginCount: number | null,
  needs: PluginNeeds,
): TabStripTab<InspectorTab>[] {
  const shown = TABS.filter(
    (item) =>
      (item.id !== 'plugins' || pluginCount !== null) &&
      (item.id !== 'pulls' || Boolean(counts.pulls)),
  );
  const compact = shown.length > 3;
  return shown.map((item) =>
    item.id === 'plugins'
      ? {
          ...pluginsTab(item, pluginCount ?? 0, needs),
          iconOnly: tab !== 'plugins',
        }
      : {
          ...item,
          count: item.id === tab ? (counts[item.id] ?? null) : null,
          iconOnly: compact && item.id !== tab,
        },
  );
}

function InspectorBody({
  tab,
  agents,
  timeline,
  pullRequests,
  notes,
}: Omit<
  ThreadInspectorProps,
  | 'tab'
  | 'onTabChange'
  | 'placement'
  | 'onClose'
  | 'title'
  | 'plugins'
  | 'failedReads'
> & {
  tab: Exclude<InspectorTab, 'plugins'>;
}): React.JSX.Element {
  if (tab === 'agents') {
    return <AgentsTab {...agents} />;
  }
  return (
    <div
      data-slot="thread-inspector-tab"
      data-tab={tab}
      className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-3">
      {tab === 'pulls' ? <ThreadPullRequestsSection {...pullRequests} /> : null}
      {tab === 'timeline' ? <TimelineTab {...timeline} /> : null}
      {tab === 'notes' ? <NotesBody {...notes} /> : null}
    </div>
  );
}

/**
 * The thread's one side panel: tabs over the thread's agents, its timeline
 * (goals, stages and what happened), its pull requests, its notes and its
 * plugin blocks.
 *
 * The plugin blocks stay mounted, hidden, while another tab is shown, so their
 * commands go on for the tab's mark and what the reader typed on a plugin's
 * page stays.
 */
export function ThreadInspector({
  tab,
  onTabChange,
  placement,
  title,
  onClose,
  agents,
  timeline,
  pullRequests,
  notes,
  failedReads = NO_FAILED_READS,
  plugins,
}: ThreadInspectorProps): React.JSX.Element {
  const { reveal = null, onRevealed, ...pluginProps } = plugins;
  const pluginsPanel = useRef<HTMLDivElement>(null);
  const [needs, setNeeds] = useState<Readonly<Record<string, PluginNeed>>>({});
  const onNeedChange = useLatestCallback(
    (key: string, need: PluginNeed): void =>
      setNeeds((current) =>
        current[key] === need ? current : { ...current, [key]: need },
      ),
    [],
  );
  const pluginKeys = plugins.parts.flatMap(({ blocks, runs, problem }) =>
    problem === null ? blocks.map(({ slug }) => runs.keyOf(slug)) : [],
  );
  const hasPlugins = plugins.parts.some(
    ({ blocks, problem }) => blocks.length > 0 || problem !== null,
  );
  const pullCount = pullRequests.results.length;
  const shown: InspectorTab =
    (tab === 'plugins' && !hasPlugins) || (tab === 'pulls' && pullCount === 0)
      ? 'agents'
      : tab;
  const counts: Partial<Record<InspectorTab, number | string>> = {
    agents: agents.agents.length,
    pulls: pullCount,
    notes: teamNoteCount(notes.teamNotes).figure,
  };
  const tabs = tabsFor(
    shown,
    counts,
    hasPlugins ? pluginKeys.length : null,
    countNeeds(needs, pluginKeys),
  );
  const revealed = shown === 'plugins' ? reveal : null;
  useLayoutEffect(() => {
    const panel = pluginsPanel.current;
    if (revealed === null || panel === null) {
      return;
    }
    const block = [
      ...panel.querySelectorAll<HTMLElement>('[data-plugin-key]'),
    ].find((each) => each.dataset.pluginKey === revealed);
    const section = block?.closest('section, [data-slot="plugin-part-head"]');
    if (section) {
      panel.scrollTop +=
        section.getBoundingClientRect().top - panel.getBoundingClientRect().top;
    }
    onRevealed?.();
  }, [revealed, onRevealed]);
  const strip = (
    <TabStrip
      tabs={tabs}
      value={shown}
      onSelect={onTabChange}
      label="Thread inspector"
      idPrefix="thread-inspector"
      className="min-w-0 flex-1 border-b-0 pb-0"
    />
  );
  const body = (
    <>
      {shown === 'plugins' ? null : (
        <InspectorBody
          tab={shown}
          agents={agents}
          timeline={timeline}
          pullRequests={pullRequests}
          notes={notes}
        />
      )}
      {!hasPlugins ? null : (
        <div
          ref={pluginsPanel}
          data-slot="thread-inspector-tab"
          data-tab="plugins"
          hidden={shown !== 'plugins'}
          className={cn(
            'flex min-h-0 flex-1 flex-col overflow-y-auto',
            shown !== 'plugins' && 'hidden',
          )}>
          <PluginBlocks {...pluginProps} onNeedChange={onNeedChange} />
        </div>
      )}
      <FailedReadsLine reads={failedReads} />
    </>
  );

  if (placement === 'page') {
    return (
      <div
        data-slot="thread-inspector"
        data-placement="page"
        className="flex h-full min-h-0 w-full flex-col bg-background">
        <div className="flex min-w-0 shrink-0 items-center gap-1 px-2 pt-2">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className={PHONE_TOUCH_TILE_CLASS}
            aria-label="Back to the thread"
            onClick={onClose}>
            <ChevronLeft className="size-4" />
          </Button>
          <span className="type-body min-w-0 flex-1 truncate font-semibold text-foreground">
            {title}
          </span>
        </div>
        <div className="shrink-0 px-3">{strip}</div>
        <div className="flex min-h-0 flex-1 flex-col">{body}</div>
      </div>
    );
  }

  return (
    <aside
      data-slot="thread-inspector"
      data-placement="column"
      aria-label="Thread inspector"
      className={cn(
        'relative flex h-full min-h-0 w-[360px] shrink-0 flex-col bg-sidebar',
        // Drawn over the edge: a border would take 1px of the column's 360.
        'before:pointer-events-none before:absolute before:inset-y-0 before:left-0 before:z-10 before:w-px before:bg-border',
      )}>
      <div className="flex h-[46px] shrink-0 items-center gap-[2px] border-b border-border pr-[6px] pl-[8px]">
        {strip}
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label="Close thread inspector"
          title="Close thread inspector"
          onClick={onClose}>
          <X className="size-4" />
        </Button>
      </div>
      <div className="flex min-h-0 flex-1 flex-col">{body}</div>
    </aside>
  );
}
