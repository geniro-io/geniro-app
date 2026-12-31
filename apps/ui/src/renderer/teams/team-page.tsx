import { MessagesSquare } from 'lucide-react';
import { useRef } from 'react';

import { FileActions } from '../chats/file-viewer';
import type { WayBack } from '../components/came-from';
import {
  FLOATING_STATUS_SCROLLER,
  FloatingStatus,
} from '../components/floating-status';
import { LIBRARY_PAGE_COLUMN } from '../components/library-header';
import { LoadFailed, LoadingState } from '../components/load-state';
import { PAGE_BODY_SCROLL, PageHeader } from '../components/page-header';
import { Button } from '../components/ui/button';
import { cn } from '../components/ui/utils';
import { useNarrowViewport } from '../components/use-narrow-viewport';
import { useSectionFocus } from '../components/use-section-focus';

/** A part of a team that opens as a page of its own from its row. */
export type TeamSection =
  | 'triggers'
  | 'instructions'
  | 'knowledge'
  | 'memory'
  | 'stats'
  | 'improvements'
  | ResultsSection;

/** A page behind a row of Results. */
export type ResultsSection = 'calls' | 'tools' | 'stage-times' | 'first-read';

/** The section a page inside another one goes back to; null for one opened from the team. */
export function parentSectionOf(section: TeamSection): TeamSection | null {
  switch (section) {
    case 'calls':
    case 'tools':
    case 'stage-times':
    case 'first-read':
      return 'stats';
    default:
      return null;
  }
}

/** What names the page of a team that follows another: that one's name and the way to it, the project's dot, and a name of its own. */
export interface FollowingTeam {
  baseName: string;
  onOpenBase: () => void;
  lead?: React.ReactNode;
  /** The team's own name, when it is not the base's with the project's after it. */
  ownName: string | null;
}

/** The own name beside the project's, on the title's line; a phone says it in the line under the title. */
function useOwnNameTail(following: FollowingTeam | null): React.ReactNode {
  const narrow = useNarrowViewport();
  return narrow ||
    following === null ||
    following.ownName === null ? undefined : (
    <span
      data-slot="team-own-name"
      className="max-w-[240px] truncate text-[13px] text-muted-foreground">
      {following.ownName}
    </span>
  );
}

const baseParentsOf = (
  following: FollowingTeam | null,
): { label: string; onPress: () => void }[] =>
  following === null
    ? []
    : [{ label: following.baseName, onPress: following.onOpenBase }];

function phoneSubOf(following: FollowingTeam | null): string {
  return following === null
    ? ''
    : [following.baseName, following.ownName ?? []].flat().join(' · ');
}

export const TEAM_SECTION_TITLE: Record<TeamSection, string> = {
  triggers: 'Triggers',
  instructions: 'Instructions',
  knowledge: 'Knowledge',
  memory: 'Memory',
  stats: 'Results',
  improvements: 'Improvements',
  calls: 'Calls between agents',
  tools: 'Tools and connections',
  'stage-times': 'Stages',
  'first-read': 'What agents read first',
};

/**
 * A team's page: the header (Teams › name, the save state, the actions), any
 * banner, then the people and the settings rows, or the one section a row
 * opened (Teams › name › section). A team that follows another stands under it
 * (Teams › its base › project). The page scrolls in its own column — never
 * the window — with the open agent's or stage's panel beside it on the right, so the page
 * narrows while the panel is open.
 */
export function TeamPage({
  title,
  following = null,
  section = null,
  sectionLinked = false,
  saveState,
  onBack,
  onUp,
  cameFrom,
  onCloseSection,
  onCloseSubsection,
  headerActions,
  statuses,
  banner,
  sheet,
  children,
}: {
  /** The team's name, or the project's for one that follows another. */
  title: string;
  following?: FollowingTeam | null;
  /** The section on view; null shows the team itself. */
  section?: TeamSection | null;
  /** A link opened the section itself: its arrow leads back there, as `onBack` does, and the path to the team. */
  sectionLinked?: boolean;
  saveState?: React.ReactNode;
  /** To where the team was opened from. */
  onBack: () => void;
  /** To the library. */
  onUp: () => void;
  /** Where `onBack` goes, when that is not the library. */
  cameFrom?: WayBack | null;
  /** From a section to the team. */
  onCloseSection?: () => void;
  /** From a page inside a section to that section. */
  onCloseSubsection?: () => void;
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
  const parent = section === null ? null : parentSectionOf(section);
  const inSubsection = parent !== null && onCloseSubsection !== undefined;
  const base = baseParentsOf(following);
  const ownNameTail = useOwnNameTail(following);
  const above = [{ label: 'Teams', onPress: onUp }, ...base];
  return (
    <section data-slot="team-page" className="flex h-full min-h-0">
      <div className="flex min-w-0 flex-1 flex-col">
        <PageHeader
          parents={
            inSection
              ? [
                  ...above,
                  { label: title, onPress: onCloseSection },
                  ...(inSubsection
                    ? [
                        {
                          label: TEAM_SECTION_TITLE[parent],
                          onPress: onCloseSubsection,
                        },
                      ]
                    : []),
                ]
              : above
          }
          title={inSection ? TEAM_SECTION_TITLE[section] : title}
          titleLead={inSection ? undefined : following?.lead}
          titleTail={inSection ? undefined : ownNameTail}
          backLabel={inSection ? undefined : 'Teams'}
          saveState={
            saveState === undefined ? undefined : (
              <span className="flex min-w-0 max-sm:flex-1 max-sm:basis-0 max-sm:overflow-x-clip">
                {saveState}
              </span>
            )
          }
          actions={headerActions}
          column={LIBRARY_PAGE_COLUMN}
          wrapTitle
          onBack={
            inSubsection
              ? onCloseSubsection
              : inSection && !sectionLinked
                ? onCloseSection
                : onBack
          }
          cameFrom={inSection && !sectionLinked ? null : cameFrom}
          keptParents={
            inSection
              ? [...base, { label: title, onPress: onCloseSection }]
              : base
          }
          phoneSub={
            inSection ? (
              <span className="max-w-[45%] shrink-0 truncate">{title}</span>
            ) : (
              phoneSubOf(following)
            )
          }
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
              'flex flex-col gap-[24px] pt-[20px] pb-[max(96px,var(--floating-status-room,0px))] max-sm:pt-[12px]',
              LIBRARY_PAGE_COLUMN,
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
  following = null,
  error,
  repair = null,
  headerActions,
  onRetry,
  onBack,
  onUp,
  cameFrom,
}: {
  title: string;
  following?: FollowingTeam | null;
  error: string | null;
  repair?: TeamRepair | null;
  headerActions?: React.ReactNode;
  onRetry: () => void;
  onBack: () => void;
  onUp: () => void;
  cameFrom?: WayBack | null;
}): React.JSX.Element {
  const ownNameTail = useOwnNameTail(following);
  return (
    <section data-slot="team-opening" className="flex h-full min-h-0 flex-col">
      <PageHeader
        parents={[
          { label: 'Teams', onPress: onUp },
          ...baseParentsOf(following),
        ]}
        cameFrom={cameFrom}
        keptParents={baseParentsOf(following)}
        title={title}
        titleLead={following?.lead}
        titleTail={ownNameTail}
        backLabel="Teams"
        actions={headerActions}
        column={LIBRARY_PAGE_COLUMN}
        onBack={onBack}
        phoneSub={phoneSubOf(following)}
        wrapTitle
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
