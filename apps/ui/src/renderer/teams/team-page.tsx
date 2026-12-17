import { useId } from 'react';

import { LoadFailed, LoadingState } from '../components/load-state';
import {
  PAGE_BODY_SCROLL,
  PageHeader,
  WIDE_PAGE_COLUMN,
} from '../components/page-header';
import {
  tabId,
  tabPanelId,
  TabStrip,
  type TabStripTab,
} from '../components/tab-strip';
import { cn } from '../components/ui/utils';

export type TeamTab = 'setup' | 'memory' | 'stats';

/**
 * A team's page: the 46px header (Teams › name, the save state, the actions),
 * the summary strip, any banner, then the Setup / Memory / Statistics tabs. The
 * page scrolls in its own column — never the window — with the member sheet
 * beside it on the right, so the page narrows while the sheet is open.
 */
export function TeamPage({
  title,
  saveState,
  onBack,
  headerActions,
  summary,
  banner,
  tab,
  onTab,
  memoryCount,
  setupTab,
  memoryTab,
  statsTab,
  sheet,
  dock,
}: {
  title: string;
  saveState?: React.ReactNode;
  onBack: () => void;
  headerActions: React.ReactNode;
  summary: React.ReactNode;
  banner?: React.ReactNode;
  tab: TeamTab;
  onTab: (tab: TeamTab) => void;
  /** Team memories; null while not counted. */
  memoryCount: number | null;
  setupTab: React.ReactNode;
  memoryTab: React.ReactNode;
  statsTab: React.ReactNode;
  sheet?: React.ReactNode;
  dock?: React.ReactNode;
}): React.JSX.Element {
  const idPrefix = useId();
  const tabs: TabStripTab<TeamTab>[] = [
    { id: 'setup', label: 'Setup' },
    { id: 'memory', label: 'Memory', count: memoryCount },
    { id: 'stats', label: 'Statistics' },
  ];
  const panel = (id: TeamTab, content: React.ReactNode): React.JSX.Element => (
    <div
      id={tabPanelId(idPrefix, id)}
      role="tabpanel"
      aria-labelledby={tabId(idPrefix, id)}
      hidden={tab !== id}
      className="outline-none">
      {tab === id ? content : null}
    </div>
  );
  return (
    <section data-slot="team-page" className="flex h-full min-h-0">
      <div className="flex min-w-0 flex-1 flex-col">
        <PageHeader
          parents={['Teams']}
          title={title}
          saveState={
            saveState === undefined ? undefined : (
              <span className="flex min-w-0 max-sm:flex-1 max-sm:basis-0 max-sm:overflow-hidden">
                {saveState}
              </span>
            )
          }
          actions={headerActions}
          column={WIDE_PAGE_COLUMN}
          onBack={onBack}
          phoneSub=""
        />
        <div data-slot="team-page-scroll" className={PAGE_BODY_SCROLL}>
          <div
            className={cn(
              'flex flex-col gap-[22px] pt-[20px] pb-[40px]',
              WIDE_PAGE_COLUMN,
            )}>
            {summary}
            {banner}
            <TabStrip
              tabs={tabs}
              value={tab}
              onSelect={onTab}
              label="Team sections"
              idPrefix={idPrefix}
            />
            {panel('setup', setupTab)}
            {panel('memory', memoryTab)}
            {panel('stats', statsTab)}
          </div>
        </div>
        {dock}
      </div>
      {sheet}
    </section>
  );
}

/** A team's page while its team is read: its header at once, then the loader, or why it did not open. */
export function TeamOpening({
  title,
  error,
  onRetry,
  onBack,
}: {
  title: string;
  error: string | null;
  onRetry: () => void;
  onBack: () => void;
}): React.JSX.Element {
  return (
    <section data-slot="team-opening" className="flex h-full min-h-0 flex-col">
      <PageHeader
        parents={['Teams']}
        title={title}
        column={WIDE_PAGE_COLUMN}
        onBack={onBack}
        phoneSub=""
      />
      <div className="min-h-0 flex-1">
        {error === null ? (
          <LoadingState>Opening the team…</LoadingState>
        ) : (
          <LoadFailed what="the team" message={error} onRetry={onRetry} />
        )}
      </div>
    </section>
  );
}
