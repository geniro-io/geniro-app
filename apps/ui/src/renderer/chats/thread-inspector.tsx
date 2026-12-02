import { ChevronLeft, History, NotebookPen, UsersRound, X } from 'lucide-react';
import type { ComponentProps } from 'react';

import { SideSheet } from '../components/side-sheet';
import { TabStrip, type TabStripTab } from '../components/tab-strip';
import { Button } from '../components/ui/button';
import { cn } from '../components/ui/utils';
import { AgentsTab, ThreadPullRequestsSection } from './agents-panel';
import { NotesBody } from './notes-dialog';
import { TimelineTab } from './timeline-tab';

export type InspectorTab = 'agents' | 'timeline' | 'notes';

/**
 * Where the inspector stands: beside the thread as a third column (desktop),
 * over it with a scrim (tablet), or as one full-screen page (phone).
 */
export type InspectorPlacement = 'column' | 'overlay' | 'page';

const TABS: readonly TabStripTab<InspectorTab>[] = [
  { id: 'agents', label: 'Agents', icon: UsersRound },
  { id: 'timeline', label: 'Timeline', icon: History },
  { id: 'notes', label: 'Notes', icon: NotebookPen },
];

export interface ThreadInspectorProps {
  tab: InspectorTab;
  onTabChange: (tab: InspectorTab) => void;
  placement: InspectorPlacement;
  /** The thread's title, drawn beside the page's back control on a phone. */
  title: string;
  /** The column's ×, the overlay's ×, the page's back. */
  onClose: () => void;
  agents: ComponentProps<typeof AgentsTab>;
  timeline: ComponentProps<typeof TimelineTab>;
  /** The thread's pull requests with their outcome history, over the timeline. */
  pullRequests: ComponentProps<typeof ThreadPullRequestsSection>;
  notes: ComponentProps<typeof NotesBody>;
}

function tabsFor(
  tab: InspectorTab,
  counts: Partial<Record<InspectorTab, number>>,
): TabStripTab<InspectorTab>[] {
  return TABS.map((item) => ({
    ...item,
    count: item.id === tab ? (counts[item.id] ?? null) : null,
  }));
}

function InspectorBody({
  tab,
  agents,
  timeline,
  pullRequests,
  notes,
}: Omit<
  ThreadInspectorProps,
  'tab' | 'onTabChange' | 'placement' | 'onClose' | 'title'
> & {
  tab: InspectorTab;
}): React.JSX.Element {
  if (tab === 'agents') {
    return <AgentsTab {...agents} />;
  }
  return (
    <div
      data-slot="thread-inspector-tab"
      data-tab={tab}
      className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-3">
      {tab === 'timeline' && pullRequests.results.length > 0 ? (
        <ThreadPullRequestsSection {...pullRequests} />
      ) : null}
      {tab === 'timeline' ? <TimelineTab {...timeline} /> : null}
      {tab === 'notes' ? <NotesBody {...notes} /> : null}
    </div>
  );
}

/**
 * The thread's one side panel: three tabs over the thread's agents, its
 * timeline (goals, stages and what happened) and its notes.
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
}: ThreadInspectorProps): React.JSX.Element {
  const counts: Partial<Record<InspectorTab, number>> = {
    agents: agents.agents.length,
    notes: notes.teamNotes.length,
  };
  const tabs = tabsFor(tab, counts);
  const strip = (
    <TabStrip
      tabs={tabs}
      value={tab}
      onSelect={onTabChange}
      label="Thread inspector"
      idPrefix="thread-inspector"
      className="min-w-0 flex-1 border-b-0 pb-0"
    />
  );
  const body = (
    <InspectorBody
      tab={tab}
      agents={agents}
      timeline={timeline}
      pullRequests={pullRequests}
      notes={notes}
    />
  );

  if (placement === 'overlay') {
    return (
      <SideSheet
        open
        onClose={onClose}
        title="Thread"
        scrim
        hideTitle
        tabs={strip}>
        {body}
      </SideSheet>
    );
  }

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
        'flex h-full min-h-0 w-[360px] shrink-0 flex-col border-l border-border bg-sidebar',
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
