import { MessagesSquare } from 'lucide-react';
import { useRef } from 'react';

import { FileActions } from '../chats/file-viewer';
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
import { Button } from '../components/ui/button';
import { cn } from '../components/ui/utils';
import { useSectionFocus } from '../components/use-section-focus';

/** A part of a team that opens as a page of its own from its row. */
export type TeamSection =
  | 'based'
  | 'stages'
  | 'instructions'
  | 'knowledge'
  | 'memory'
  | 'stats'
  | 'used-by';

export const TEAM_SECTION_TITLE: Record<TeamSection, string> = {
  based: 'Based on it',
  stages: 'Stages',
  instructions: 'Instructions',
  knowledge: 'Knowledge',
  memory: 'Memory',
  stats: 'Statistics',
  'used-by': 'Works by default in',
};

/**
 * A team's page: the header (Agents › name, the save state, the actions), any
 * banner, then the people and the settings rows, or the one section a row
 * opened (Agents › name › section). The page scrolls in its own column — never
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
                  { label: 'Agents', onPress: onBack },
                  { label: title, onPress: onCloseSection },
                ]
              : ['Agents']
          }
          title={
            !inSection
              ? title
              : section === 'based'
                ? `Based on ${title}`
                : TEAM_SECTION_TITLE[section]
          }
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

/** A team whose file does not load: what is wrong with it and the ways to repair it. */
export interface TeamRepair {
  path: string;
  reason: string;
  /** Opens a chat whose agent repairs the file; null for one no chat can take. */
  onFixWithChat: (() => void) | null;
  opening: boolean;
}

/**
 * A team's page while its team is read: its header at once, then the loader, or
 * why it did not open, with `repair` for a file that does not load.
 */
export function TeamOpening({
  title,
  error,
  repair = null,
  headerActions,
  onRetry,
  onBack,
}: {
  title: string;
  error: string | null;
  repair?: TeamRepair | null;
  headerActions?: React.ReactNode;
  onRetry: () => void;
  onBack: () => void;
}): React.JSX.Element {
  return (
    <section data-slot="team-opening" className="flex h-full min-h-0 flex-col">
      <PageHeader
        parents={['Agents']}
        title={title}
        actions={headerActions}
        column={PEOPLE_PAGE_COLUMN}
        onBack={onBack}
        phoneSub=""
      />
      <div className="min-h-0 flex-1 overflow-y-auto">
        {error === null ? (
          <LoadingState>Opening the team…</LoadingState>
        ) : repair === null ? (
          <LoadFailed what="the team" message={error} onRetry={onRetry} />
        ) : (
          <div
            data-slot="team-unreadable"
            className="flex flex-col items-center gap-[8px] px-[24px] pt-[16vh] pb-[24px]">
            <LoadFailed
              what="the team"
              message={repair.reason}
              onRetry={onRetry}
              className="h-auto w-full p-0"
            />
            <div className="flex w-full max-w-[420px] flex-wrap items-center justify-center gap-[4px] text-center">
              {repair.onFixWithChat === null ? null : (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  className="max-sm:h-touch"
                  busy={repair.opening}
                  onClick={repair.onFixWithChat}>
                  <MessagesSquare className="size-3.5" />
                  Fix with chat
                </Button>
              )}
              <FileActions path={repair.path} editable />
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
