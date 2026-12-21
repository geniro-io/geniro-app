import { formatDateTime, formatRelativeTime } from '../chats/relative-time';
import {
  ThreadFace,
  type ThreadFaceLook,
  type ThreadFaceSize,
} from './thread-face';
import {
  PullRequestLabel,
  ThreadLabelsRow,
  type ThreadLabelsView,
  type ThreadPullRequest,
} from './thread-labels';
import { GALLERY_ACTION_CLASS, useCardLayout } from './transcript-card';
import { Button } from './ui/button';
import { PHONE_TOUCH_REACH_TALL_CLASS } from './ui/touch-reach';
import { cn } from './ui/utils';

/** Who a thread is, as the command center's graph shows it. */
export interface ThreadIdentity extends ThreadLabelsView {
  title: string;
  face: ThreadFaceLook;
  pullRequest: ThreadPullRequest | null;
}

/** A thread known by its title alone: a plain face and no labels. */
export function bareThreadIdentity(title: string): ThreadIdentity {
  return {
    title,
    face: { kind: 'unknown' },
    pullRequest: null,
    status: null,
    agentLabel: null,
    isTeam: false,
    boardCard: null,
    project: null,
    projectColor: null,
  };
}

function hasLabels(identity: ThreadIdentity): boolean {
  return (
    identity.status !== null ||
    identity.agentLabel !== null ||
    identity.boardCard !== null ||
    identity.project !== null
  );
}

function ThreadTitle({
  identity,
  slot,
  onOpen,
  className,
}: {
  identity: ThreadIdentity;
  slot: string;
  onOpen?: () => void;
  className: string;
}): React.JSX.Element {
  if (onOpen === undefined) {
    return (
      <span
        data-slot={`${slot}-title`}
        title={identity.title}
        className={className}>
        {identity.title}
      </span>
    );
  }
  return (
    <button
      type="button"
      data-slot={`${slot}-title`}
      title={`Open ${identity.title}`}
      onClick={onOpen}
      className={cn(
        className,
        'cursor-pointer rounded-sm decoration-muted-foreground/60 underline-offset-2 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring',
      )}>
      {identity.title}
    </button>
  );
}

/**
 * A thread's head: its face, its title — a press away from the thread where
 * the view can open one — its pull request, and the labels its node on the
 * graph wears. Each part's slot is `slot` followed by what it is. Compact, it
 * is one line: a 24px face, then the title, its pull request and its labels,
 * with the aside at the end of that line; it never wraps.
 */
export function ThreadHead({
  identity,
  slot,
  onOpen,
  aside,
  ringClassName,
  wrap = false,
  compact = false,
  showChips = true,
  titleSuffix,
  faceSize = 'md',
  crewShown,
  faceColumnClassName,
  faceColumn = true,
  below,
  linkPullRequest,
}: {
  identity: ThreadIdentity;
  slot: string;
  onOpen?: () => void;
  /** Makes the pull request's label open it, where the view can open a link. */
  linkPullRequest?: (url: string, label: React.ReactNode) => React.ReactNode;
  /** Drawn at the end of the title line. */
  aside?: React.ReactNode;
  ringClassName?: string;
  /** Fold the title onto a second line and run the labels onto more, rather than cut either. */
  wrap?: boolean;
  /** The one-line head of a transcript card: the labels share the title's line. */
  compact?: boolean;
  /** False leaves the pull request and the labels out, for a head whose line has no room for them. */
  showChips?: boolean;
  /** Drawn right after the title, on its line. */
  titleSuffix?: React.ReactNode;
  faceSize?: ThreadFaceSize;
  /** How many of a team's faces the face draws before its `+N`. */
  crewShown?: number;
  /** Sizes the face's column, so titles line up down a list whose faces differ in width. */
  faceColumnClassName?: string;
  /** False gives the title the whole width: the caller draws the face elsewhere. */
  faceColumn?: boolean;
  /** Drawn under the labels, in the title's column. */
  below?: React.ReactNode;
}): React.JSX.Element {
  const wrapped = wrap && !compact;
  const title = (
    <ThreadTitle
      identity={identity}
      slot={slot}
      onOpen={onOpen}
      className={cn(
        'min-w-0 text-left text-[13px] leading-5 font-semibold text-foreground',
        wrapped ? 'line-clamp-2 break-words' : 'truncate',
      )}
    />
  );
  const pullRequestLabel =
    !showChips || identity.pullRequest === null ? null : (
      <PullRequestLabel
        pullRequest={identity.pullRequest}
        slot={`${slot}-pull-request`}
      />
    );
  const pullRequestUrl = identity.pullRequest?.url ?? null;
  const pullRequest =
    pullRequestUrl === null || linkPullRequest === undefined
      ? pullRequestLabel
      : linkPullRequest(pullRequestUrl, pullRequestLabel);
  const trailing =
    aside === undefined ? null : (
      <span
        data-slot={`${slot}-aside`}
        className="ml-auto flex shrink-0 items-center gap-1.5">
        {aside}
      </span>
    );
  const labels =
    showChips && hasLabels(identity) ? (
      <ThreadLabelsRow
        view={identity}
        slot={slot}
        wrap={wrapped}
        className={compact ? 'shrink-[3]' : undefined}
      />
    ) : null;

  if (compact) {
    return (
      <div
        data-slot={`${slot}-head`}
        data-compact={true}
        className="flex min-w-0 items-center gap-2">
        <ThreadFace
          look={identity.face}
          slot={`${slot}-face`}
          ringClassName={ringClassName}
          size="sm"
        />
        <div className="flex min-w-0 flex-1 items-center gap-1.5">
          {title}
          {titleSuffix}
          {pullRequest}
          {labels}
          {trailing}
        </div>
      </div>
    );
  }

  return (
    <div
      data-slot={`${slot}-head`}
      className={cn(
        'flex min-w-0 gap-2.5',
        wrapped ? 'items-start' : 'items-center',
      )}>
      {faceColumn ? (
        <span className={cn('flex shrink-0', faceColumnClassName)}>
          <ThreadFace
            look={identity.face}
            slot={`${slot}-face`}
            ringClassName={ringClassName}
            size={faceSize}
            crewShown={crewShown}
          />
        </span>
      ) : null}
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <div
          className={cn(
            'flex min-w-0 gap-1.5',
            wrapped ? 'items-start' : 'items-center',
          )}>
          {title}
          {titleSuffix}
          {pullRequest}
          {trailing}
        </div>
        {labels}
        {below}
      </div>
    </div>
  );
}

/**
 * A thread card's foot: when it last moved, after an optional mark, and its
 * actions at the end of the line, off the title so the title keeps its room.
 * Narrower than 480px, its worded actions draw their icons alone, so they keep
 * one line.
 */
export function ThreadFoot({
  slot,
  at,
  now,
  lead,
  children,
}: {
  slot: string;
  /** The moment the foot dates the card by; null draws no time. */
  at: string | null;
  now?: number;
  /** Drawn before the time, e.g. a mark that the thread sat idle. */
  lead?: React.ReactNode;
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <div
      data-slot={`${slot}-foot`}
      className="@container/foot flex h-6 shrink-0 items-center justify-between gap-2">
      {at === null ? (
        <span />
      ) : (
        <span
          data-slot={`${slot}-time`}
          title={formatDateTime(at)}
          className="flex min-w-0 shrink-0 items-center gap-1 text-[11.5px] whitespace-nowrap text-hint tabular-nums">
          {lead}
          {formatRelativeTime(at, now)}
        </span>
      )}
      <span className="flex shrink-0 items-center gap-1.5 max-sm:gap-[6px]">
        {children}
      </span>
    </div>
  );
}

/** The quiet icon buttons at the end of a thread head. */
export function ThreadHeadIcon({
  slot,
  label,
  title,
  icon,
  onClick,
}: {
  slot: string;
  label: string;
  title: string;
  icon: React.ReactNode;
  onClick: () => void;
}): React.JSX.Element {
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      data-slot={slot}
      className={cn(
        'shrink-0 text-muted-foreground hover:text-foreground [&_svg]:size-3.5',
        PHONE_TOUCH_REACH_TALL_CLASS,
      )}
      aria-label={label}
      title={title}
      onClick={onClick}>
      {icon}
    </Button>
  );
}

/** A quiet worded action on a thread: a borderless ghost button, its icon before the word. */
const GALLERY_VARIANT = {
  primary: 'default',
  secondary: 'secondary',
  quiet: 'ghost',
} as const;

/**
 * The forms of a Needs you thread card's action block: the one full-width
 * primary, a labelled button of the row under it (icon over its word), or the
 * quiet press set apart from both.
 */
export type ThreadActionForm = 'block' | 'stacked' | 'apart';

/** The fill and height of a labelled button of the Inbox card's row, which its ⋯ trigger shares. */
export const STACKED_ACTION_VARIANT = 'secondary';
export const STACKED_ACTION_HEIGHT = 'h-[52px]';

const ACTION_FORM: Record<
  ThreadActionForm,
  { variant: 'default' | 'secondary' | 'ghost'; className: string }
> = {
  block: {
    variant: 'default',
    className: 'h-[44px] w-full gap-2 text-[14px] [&_svg]:size-4',
  },
  stacked: {
    variant: STACKED_ACTION_VARIANT,
    className: `${STACKED_ACTION_HEIGHT} min-w-0 flex-1 basis-0 flex-col gap-1 px-1 text-[12px] [&_svg]:size-4`,
  },
  apart: {
    variant: 'ghost',
    className:
      'h-[44px] gap-1.5 px-3 text-[13px] text-muted-foreground hover:text-foreground [&_svg]:size-4',
  },
};

export function ThreadActionButton({
  slot,
  label,
  title,
  icon,
  children,
  onClick,
  emphasis,
  form,
  busy,
  expanded,
}: {
  slot: string;
  label: string;
  title: string;
  icon: React.ReactNode;
  children: React.ReactNode;
  onClick: (anchor: HTMLButtonElement) => void;
  /** How it stands among a Needs you gallery card's large footer buttons; without it, or outside the gallery, it is the small quiet press, as tall as a phone's touch in the gallery. On a phone every one but the primary is drawn as its icon alone, its words left to the label and tooltip, so a full footer keeps one row. */
  emphasis?: keyof typeof GALLERY_VARIANT;
  /** Its form in a Needs you thread card's action block, which overrides `emphasis`. */
  form?: ThreadActionForm;
  busy?: boolean;
  /** For a press that opens and closes something beside it, whether that is open now. */
  expanded?: boolean;
}): React.JSX.Element {
  const layout = useCardLayout();
  if (form !== undefined) {
    const look = ACTION_FORM[form];
    return (
      <Button
        type="button"
        variant={look.variant}
        data-slot={slot}
        data-form={form}
        aria-label={label}
        aria-expanded={expanded}
        title={title}
        busy={busy}
        className={look.className}
        onClick={(event) => onClick(event.currentTarget)}>
        {icon}
        <span
          className={form === 'stacked' ? 'max-w-full truncate' : undefined}>
          {children}
        </span>
      </Button>
    );
  }
  const large = layout === 'gallery' && emphasis !== undefined;
  const compact = large && emphasis !== 'primary';
  return (
    <Button
      type="button"
      size="sm"
      variant={large ? GALLERY_VARIANT[emphasis] : 'ghost'}
      data-slot={slot}
      data-emphasis={large ? emphasis : undefined}
      aria-label={label}
      aria-expanded={expanded}
      title={title}
      className={
        large
          ? cn(
              GALLERY_ACTION_CLASS,
              'shrink-0',
              compact && 'max-sm:w-[44px] max-sm:px-0 [&_svg]:size-4',
            )
          : cn(
              'shrink-0 gap-1 px-2 text-xs text-muted-foreground hover:text-foreground @max-[480px]/foot:w-control @max-[480px]/foot:px-0 [&_svg]:size-3.5',
              layout === 'gallery'
                ? GALLERY_ACTION_CLASS
                : PHONE_TOUCH_REACH_TALL_CLASS,
            )
      }
      onClick={(event) => onClick(event.currentTarget)}>
      {large ? (
        compact ? (
          <span aria-hidden="true" className="contents sm:hidden">
            {icon}
          </span>
        ) : null
      ) : (
        icon
      )}
      {compact ? (
        <span className="max-sm:hidden">{children}</span>
      ) : large ? (
        children
      ) : (
        <span className="@max-[480px]/foot:hidden">{children}</span>
      )}
    </Button>
  );
}
