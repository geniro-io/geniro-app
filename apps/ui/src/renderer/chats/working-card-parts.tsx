import { LeadBadge, leadFaceTitle } from '../components/lead-mark';
import { type AvatarLook, MemberAvatar } from '../components/member-avatar';
import { Spinner } from '../components/ui/spinner';
import { cn } from '../components/ui/utils';

/**
 * A control of a working-agents or working-threads panel under the pointer:
 * the menu's row tint, since `muted` is one shade off this popover surface in
 * the dark theme.
 */
export const CONTROL_HOVER =
  'transition-colors duration-150 ease-out hover:bg-accent motion-reduce:transition-none';

export type TileActivity = 'working' | 'waiting' | 'idle';

/** The one agent a folded card draws its face from. */
export interface AgentsTileFace {
  name: string;
  colorKey: string;
  avatar?: AvatarLook;
  /** The team's lead: badged, and titled "— lead". */
  lead?: boolean;
}

/** Where the +N sits: `chip` in the row after the face, `pill` under it, `card` over the corner. */
const MORE_PLACEMENT: Record<'card' | 'chip' | 'pill', string> = {
  card: 'absolute right-px bottom-px px-0.5 leading-[10px]',
  chip: 'px-[3px] leading-[10px]',
  pill: 'absolute left-1/2 -bottom-[4px] -translate-x-1/2 px-[3px] leading-[9px]',
};

/** The folded card at rest: one readable face, how many more, and whether anyone works. */
export function AgentsTile({
  face,
  others,
  activity,
  size = 'card',
}: {
  face: AgentsTileFace;
  others: number;
  activity: TileActivity;
  /**
   * `chip` fits a 24px shelf chip with its +N in the row after the face;
   * `pill` is the compact pill's 24px tile with its +N under the face; `card`
   * is the floating card's 32px tile.
   */
  size?: 'card' | 'chip' | 'pill';
}): React.JSX.Element {
  const small = size !== 'card';
  const pill = size === 'pill';
  const flow = size === 'chip' && others > 0;
  const frame = flow
    ? 'flex h-[24px] items-center gap-[2px]'
    : cn(
        'relative grid',
        small ? 'size-[24px]' : 'size-8',
        pill || others === 0 ? 'place-items-center' : 'place-items-start p-px',
      );
  return (
    <span
      data-slot="working-agents-tile"
      data-activity={activity}
      data-size={size}
      className={frame}>
      <span
        className={cn(
          'relative flex items-center justify-center',
          small ? 'size-[24px]' : 'size-7',
        )}>
        {activity === 'idle' ? null : (
          <span
            aria-hidden="true"
            data-slot="working-agents-tile-ring"
            className={cn(
              'absolute inset-0 rounded-full border-2',
              activity === 'working'
                ? 'border-info/25'
                : 'border-muted-foreground/40',
            )}
          />
        )}
        {activity === 'working' ? (
          <Spinner
            pace="frames"
            className="absolute -top-[10%] -left-[10%] size-[120%]"
          />
        ) : null}
        <MemberAvatar
          size={small ? 20 : 24}
          name={face.name}
          colorKey={face.colorKey}
          avatar={face.avatar}
          title={face.lead === true ? leadFaceTitle(face.name) : undefined}
        />
        {face.lead === true ? <LeadBadge /> : null}
      </span>
      {others > 0 ? (
        <span
          data-slot="working-agents-tile-more"
          className={cn(
            'rounded-full bg-popover text-[9px] font-medium text-foreground tabular-nums',
            MORE_PLACEMENT[size],
          )}>
          +{others}
        </span>
      ) : null}
    </span>
  );
}
