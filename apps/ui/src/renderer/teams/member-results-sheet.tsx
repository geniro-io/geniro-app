import { MemberAvatar } from '../components/member-avatar';
import { PanelResizeHandle, usePanelWidth } from '../components/panel-resize';
import { SideSheet } from '../components/side-sheet';
import { cn } from '../components/ui/utils';
import {
  TABLET_MAX_WIDTH_PX,
  useNarrowViewport,
} from '../components/use-narrow-viewport';
import type { StatsPeriodId } from '../stats/use-stats';
import { MemberPerformance } from './member-performance';
import { splitName } from './member-person';
import { AGENT_PANEL_WIDTH } from './member-sheet';
import type { TeamStatsRead } from './team-insights';
import type { MemberOf } from './team-metrics';
import { periodLabel, PeriodReadTrouble } from './team-period-read';

/**
 * Every figure of one agent beside the team's results, for one no longer in the
 * team too; a page of its own on a phone. The last period's figures stay while
 * another is read or after it failed, and the head names the period they cover.
 */
export function MemberResultsSheet({
  memberId,
  memberOf,
  active,
  read,
  period,
  onClose,
}: {
  memberId: string;
  memberOf: MemberOf;
  /** Whether the screen holding the panel is on view; a hidden one hears no keys. */
  active: boolean;
  read: TeamStatsRead;
  /** The period asked for, which the figures may not cover yet. */
  period: StatsPeriodId;
  onClose: () => void;
}): React.JSX.Element {
  const narrow = useNarrowViewport();
  const tablet = useNarrowViewport(TABLET_MAX_WIDTH_PX);
  const { width, minWidth, maxWidth, startResize, resizeTo } =
    usePanelWidth(AGENT_PANEL_WIDTH);
  const member = memberOf(memberId);
  const { name, job } = splitName(member?.name ?? memberId);
  // The whole history, which the team's own page reads, is no period of Results.
  const shown = read.data?.period === null ? null : read.data;
  const waiting =
    shown !== null && shown.period !== period && read.error === null;
  return (
    <SideSheet
      open={active}
      onClose={onClose}
      label={`Results of ${name}`}
      title={name}
      lead={
        narrow ? undefined : (
          <MemberAvatar
            name={member?.name ?? memberId}
            avatar={member?.avatar}
            colorKey={memberId}
            size={44}
          />
        )
      }
      sub={[
        member === null ? 'No longer in the team' : job || 'Results',
        periodLabel(shown?.period ?? period),
      ].join(' · ')}
      wrapHead
      status={
        <PeriodReadTrouble
          read={{ ...read, data: shown }}
          period={period}
          what="results"
        />
      }
      width={width}
      placement={tablet ? 'over' : 'beside'}
      scrim={tablet}
      resizeHandle={
        narrow ? undefined : (
          <PanelResizeHandle
            edge="left"
            label="Resize the results panel"
            onMouseDown={startResize}
            value={width}
            min={minWidth}
            max={maxWidth}
            onResize={resizeTo}
          />
        )
      }
      phonePage
      bodyClassName="gap-[16px] pt-[4px] pb-[24px] *:shrink-0">
      <div
        aria-busy={waiting || undefined}
        className={cn(
          'transition-opacity duration-fast ease-standard',
          waiting && 'opacity-50',
        )}>
        <MemberPerformance
          row={
            shown?.figures.byMember.find((row) => row.memberId === memberId) ??
            null
          }
          teamCostUsd={shown?.figures.costUsd ?? null}
          answered={shown !== null}
          error={read.error}
          onRetry={read.reload}
        />
      </div>
    </SideSheet>
  );
}
