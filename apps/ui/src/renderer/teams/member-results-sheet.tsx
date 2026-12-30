import { MemberAvatar } from '../components/member-avatar';
import { PanelResizeHandle, usePanelWidth } from '../components/panel-resize';
import { SideSheet } from '../components/side-sheet';
import {
  TABLET_MAX_WIDTH_PX,
  useNarrowViewport,
} from '../components/use-narrow-viewport';
import { MemberPerformance } from './member-performance';
import { splitName } from './member-person';
import { AGENT_PANEL_WIDTH } from './member-sheet';
import type { MemberOf } from './team-metrics';

/** Every figure of one agent beside the team's results, for one no longer in the team too; a page of its own on a phone. */
export function MemberResultsSheet({
  memberId,
  memberOf,
  active,
  period,
  onClose,
  ...performance
}: {
  memberId: string;
  memberOf: MemberOf;
  /** Whether the screen holding the panel is on view; a hidden one hears no keys. */
  active: boolean;
  /** The period the figures cover, in words. */
  period: string;
  onClose: () => void;
} & React.ComponentProps<typeof MemberPerformance>): React.JSX.Element {
  const narrow = useNarrowViewport();
  const tablet = useNarrowViewport(TABLET_MAX_WIDTH_PX);
  const { width, minWidth, maxWidth, startResize, resizeTo } =
    usePanelWidth(AGENT_PANEL_WIDTH);
  const member = memberOf(memberId);
  const { name, job } = splitName(member?.name ?? memberId);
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
        period,
      ].join(' · ')}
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
      <MemberPerformance {...performance} />
    </SideSheet>
  );
}
