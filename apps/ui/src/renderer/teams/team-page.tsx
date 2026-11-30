import { useId } from 'react';

import { PAGE_BODY_SCROLL, PageHeader } from '../components/page-header';
import {
  tabId,
  tabPanelId,
  TabStrip,
  type TabStripTab,
} from '../components/tab-strip';
import { cn } from '../components/ui/utils';

export type TeamTab = 'team' | 'memory' | 'stats';

/** One section of the Team tab: a heading, a one-line hint, its content. */
export function TeamSection({
  title,
  hint,
  action,
  children,
  slot,
}: {
  title: React.ReactNode;
  hint: string;
  action?: React.ReactNode;
  children: React.ReactNode;
  slot?: string;
}): React.JSX.Element {
  return (
    <section data-slot={slot} className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end gap-x-3 gap-y-1">
        <div className="flex min-w-0 flex-[1_1_16rem] flex-col gap-0.5">
          <h3 className="text-base font-semibold">{title}</h3>
          <p className="text-sm text-muted-foreground">{hint}</p>
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

/** The team page's content column: the header's row and the scroll column share it. */
const TEAM_COLUMN = 'mx-auto w-full max-w-[1120px] px-[24px] max-sm:px-[16px]';

/**
 * A team's page: the 46px header (Teams › name, the save state, the actions),
 * the summary strip, any banner, then the Team / Memory / Statistics tabs. The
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
  teamTab,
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
  teamTab: React.ReactNode;
  memoryTab: React.ReactNode;
  statsTab: React.ReactNode;
  sheet?: React.ReactNode;
  dock?: React.ReactNode;
}): React.JSX.Element {
  const idPrefix = useId();
  const tabs: TabStripTab<TeamTab>[] = [
    { id: 'team', label: 'Team' },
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
          saveState={saveState}
          actions={headerActions}
          column={TEAM_COLUMN}
          onBack={onBack}
        />
        <div data-slot="team-page-scroll" className={PAGE_BODY_SCROLL}>
          <div
            className={cn(
              'flex flex-col gap-[22px] pt-[20px] pb-[40px]',
              TEAM_COLUMN,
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
            {panel('team', teamTab)}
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
