import { useRef } from 'react';

import {
  FLOATING_STATUS_SCROLLER,
  FloatingStatus,
} from '../components/floating-status';
import { LoadFailed, LoadingState } from '../components/load-state';
import {
  PAGE_BODY_SCROLL,
  PageHeader,
  PEOPLE_PAGE_COLUMN,
} from '../components/page-header';
import { cn } from '../components/ui/utils';
import { useSectionFocus } from '../components/use-section-focus';

/** A part of a team that opens as a page of its own from its row. */
export type TeamSection =
  'stages' | 'instructions' | 'memory' | 'stats' | 'used-by';

export const TEAM_SECTION_TITLE: Record<TeamSection, string> = {
  stages: 'Stages',
  instructions: 'Instructions',
  memory: 'Memory',
  stats: 'Statistics',
  'used-by': 'Used by',
};

/**
 * A team's page: the header (Teams › name, the save state, the actions), any
 * banner, then the people and the settings rows, or the one section a row
 * opened (Teams › name › section). The page scrolls in its own column — never
 * the window — with the member's panel beside it on the right, so the page
 * narrows while the panel is open.
 */
export function TeamPage({
  title,
  section = null,
  saveState,
  onBack,
  onCloseSection,
  headerActions,
  statuses,
  banner,
  sheet,
  children,
}: {
  title: string;
  /** The section on view; null shows the team itself. */
  section?: TeamSection | null;
  saveState?: React.ReactNode;
  /** To the library. */
  onBack: () => void;
  /** From a section to the team. */
  onCloseSection?: () => void;
  headerActions: React.ReactNode;
  /** Statuses that come and go, each a `FloatingStatusCard` over the page's end. */
  statuses?: React.ReactNode;
  banner?: React.ReactNode;
  sheet?: React.ReactNode;
  children: React.ReactNode;
}): React.JSX.Element {
  const scroller = useRef<HTMLDivElement | null>(null);
  useSectionFocus(scroller, section);
  const inSection = section !== null && onCloseSection !== undefined;
  return (
    <section data-slot="team-page" className="flex h-full min-h-0">
      <div className="flex min-w-0 flex-1 flex-col">
        <PageHeader
          parents={
            inSection
              ? [
                  { label: 'Teams', onPress: onBack },
                  { label: title, onPress: onCloseSection },
                ]
              : ['Teams']
          }
          title={inSection ? TEAM_SECTION_TITLE[section] : title}
          saveState={
            saveState === undefined ? undefined : (
              <span className="flex min-w-0 max-sm:flex-1 max-sm:basis-0 max-sm:overflow-x-clip">
                {saveState}
              </span>
            )
          }
          actions={headerActions}
          column={PEOPLE_PAGE_COLUMN}
          onBack={inSection ? onCloseSection : onBack}
          phoneSub=""
        />
        <div
          ref={scroller}
          tabIndex={-1}
          data-slot="team-page-scroll"
          data-section={section ?? undefined}
          className={cn(
            PAGE_BODY_SCROLL,
            FLOATING_STATUS_SCROLLER,
            'outline-none',
          )}>
          <div
            className={cn(
              'flex flex-col gap-[28px] pt-[24px] pb-[max(96px,var(--floating-status-room,0px))] max-sm:gap-[24px] max-sm:pt-[16px]',
              PEOPLE_PAGE_COLUMN,
            )}>
            {banner}
            {children}
          </div>
        </div>
        <FloatingStatus>{statuses}</FloatingStatus>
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
        column={PEOPLE_PAGE_COLUMN}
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
