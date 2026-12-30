import {
  Archive,
  ArchiveRestore,
  ChevronLeft,
  Circle,
  Ellipsis,
  Flag,
  type LucideIcon,
  PanelLeft,
  PanelRight,
  ShieldQuestion,
  Undo2,
} from 'lucide-react';
import * as React from 'react';

import {
  DECIDING_SHORT_TEXT,
  DECIDING_TEXT,
} from '../components/thread-labels';
import { Button } from '../components/ui/button';
import { Menu } from '../components/ui/menu';
import { Spinner } from '../components/ui/spinner';
import { Tag } from '../components/ui/tag';
import { PHONE_TOUCH_REACH_CLASS } from '../components/ui/touch-reach';
import { cn } from '../components/ui/utils';
import { useNarrowViewport } from '../components/use-narrow-viewport';
import { ProofGlyph } from './goal-marks';
import { type ProofCount, proofHeadline } from './goal-state';
import { type HeaderActionProps, useHeaderActions } from './header-actions';
import { formatAgo, formatRelativeTime } from './relative-time';
import {
  isSilent,
  isWorkingFilterStatus,
  type RowAwaiting,
  RUN_STATUS_META,
  type RunStatusKind,
  STATUS_GROUND,
  threadStatusPhrase,
  threadStatusShortPhrase,
  type ThreadWaits,
} from './run-status';
import { AWAITING_REPLY_TEXT, threadStateOf } from './thread-state';
import { useMinuteNow } from './use-minute-clock';

const NO_WAITS: ThreadWaits = {};

/**
 * The status pill's reading — one word, one glyph, one ground, from the
 * display status and what the run waits on. Its words are the sp-header-states
 * wording; a state the reference does not draw keeps its own vocabulary.
 */
interface PillReading {
  label: string;
  /** The word below sm, where the pill is narrow; the full label shows from sm up. */
  shortLabel?: string;
  icon: LucideIcon;
  glyphClass: string;
  spin: boolean;
  /** The ground the pill sits on; quiet states draw none. */
  ground: string | null;
  /** A settled state states when it last spoke. */
  settled: boolean;
}

/** A decision the thread waits on the user for: alone while nothing it started runs, beside its live state while something does. */
const DECIDING_PILL: PillReading = {
  label: DECIDING_TEXT,
  shortLabel: DECIDING_SHORT_TEXT,
  icon: Flag,
  glyphClass: 'text-attention',
  spin: false,
  ground: STATUS_GROUND['needs-input'] ?? null,
  settled: true,
};

/** The same decision drawn beside a live state, which keeps the time. */
const DECIDING_BESIDE_PILL: PillReading = { ...DECIDING_PILL, settled: false };

/** Whether a flag stands beside the live state the pill keeps drawing. */
function flagBesideOf(
  status: RunStatusKind,
  deciding: boolean,
  archived: boolean,
): boolean {
  return deciding && !archived && isWorkingFilterStatus(status);
}

export function pillReadingOf({
  status,
  awaiting,
  archived,
  deciding,
  awaitingReply,
  waits,
  activity,
}: {
  status: RunStatusKind;
  awaiting: RowAwaiting | null;
  archived: boolean;
  deciding: boolean;
  awaitingReply: boolean;
  waits: ThreadWaits;
  activity: string | null;
}): PillReading {
  if (archived) {
    return {
      label: 'Archived',
      icon: Archive,
      glyphClass: 'text-hint',
      spin: false,
      ground: null,
      settled: false,
    };
  }
  if (deciding && status !== 'needs-input' && !isWorkingFilterStatus(status)) {
    return DECIDING_PILL;
  }
  if (threadStateOf({ status, awaitingReply }).kind === 'awaiting-reply') {
    return {
      label: AWAITING_REPLY_TEXT,
      icon: Circle,
      glyphClass: 'text-hint',
      spin: false,
      ground: null,
      settled: true,
    };
  }
  const label = threadStatusPhrase({ ...waits, status, awaiting, activity });
  if (isSilent({ ...waits, status })) {
    return {
      label,
      icon: Circle,
      glyphClass: 'text-hint',
      spin: false,
      ground: null,
      settled: false,
    };
  }
  const meta = RUN_STATUS_META[status];
  return {
    label,
    icon: meta.icon,
    glyphClass: meta.className,
    spin: meta.spin,
    ground: STATUS_GROUND[status] ?? null,
    settled:
      status === 'completed' ||
      status === 'cancelled' ||
      status === 'monitor-stopped',
  };
}

/** The pill's glyph: the spinner while the state works, else its icon. */
function PillGlyph({ reading }: { reading: PillReading }): React.JSX.Element {
  const className = cn('size-[12px] shrink-0', reading.glyphClass);
  if (reading.spin) {
    return <Spinner className={className} />;
  }
  return <reading.icon aria-hidden="true" className={className} />;
}

/**
 * The state as the header says it: one glyph and one word, the word in ink on
 * the soft ground of a state that asks for something, muted without one.
 */
function ThreadStatusPill({
  reading,
  lastActivityAt,
  slot = 'thread-status',
}: {
  reading: PillReading;
  lastActivityAt: string;
  slot?: string;
}): React.JSX.Element {
  const now = useMinuteNow();
  const time = reading.settled ? formatRelativeTime(lastActivityAt, now) : null;
  return (
    <span
      data-slot={slot}
      aria-label={reading.shortLabel === undefined ? undefined : reading.label}
      title={time === null ? reading.label : `${reading.label} · ${time}`}
      className={cn(
        'inline-flex h-[22px] shrink-0 items-center gap-[6px] whitespace-nowrap text-[12px] font-medium',
        reading.ground === null
          ? 'font-normal text-muted-foreground'
          : cn('rounded-[11px] px-[9px] text-foreground', reading.ground),
      )}>
      <PillGlyph reading={reading} />
      {reading.shortLabel === undefined ? (
        reading.label
      ) : (
        <>
          <span className="hidden @max-[480px]:inline">
            {reading.shortLabel}
          </span>
          <span className="@max-[480px]:hidden">{reading.label}</span>
        </>
      )}
      {time === null ? null : (
        <span className="text-muted-foreground @max-[480px]:hidden">
          · {time}
        </span>
      )}
    </span>
  );
}

/** A 28px icon button, muted; a toggle's pressed state takes the chips tone. */
function HeaderIconButton({
  icon,
  label,
  pressed,
  onPress,
  slot,
  glyphClass = 'size-[16px]',
}: {
  icon: LucideIcon;
  label: string;
  glyphClass?: string;
  pressed?: boolean;
  onPress: () => void;
  slot?: string;
}): React.JSX.Element {
  const Icon = icon;
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      title={label}
      aria-label={label}
      aria-pressed={pressed}
      data-slot={slot}
      onClick={onPress}
      className={cn(
        'size-[28px] rounded-md',
        PHONE_TOUCH_REACH_CLASS,
        pressed === true && 'bg-accent text-foreground',
      )}>
      <Icon aria-hidden="true" className={glyphClass} />
    </Button>
  );
}

interface ChatHeaderProps extends HeaderActionProps {
  label: string;
  /** The DISPLAY status — wider than `RunStatus` because `needs-input` is derived. */
  status: RunStatusKind;
  /** What a `needs-input` thread waits on the user for. */
  awaiting?: RowAwaiting | null;
  lastActivityAt: string;
  detailsOpen?: boolean;
  onToggleDetails?: () => void;
  /** What this run waits on, off its row (`threadWaitsOf`). */
  waits?: ThreadWaits;
  /** The daemon's activity phrase for the run, which names a wait on sub-agents. */
  activity?: string | null;
  /** A decision waits on the user: the state alone once nothing runs, a flag beside the live state while something does. */
  deciding?: boolean;
  /** The manager waits on this thread's reply, as its command center card says. */
  awaitingReply?: boolean;
  onUnarchive?: () => void;
  /** How many goals are proven, in a chat whose goals carry checks. */
  proof?: ProofCount | null;
  onOpenGoals?: () => void;
  onBack?: () => void;
  /** Where `onBack` leads, when that is not the chat list. */
  backLabel?: string;
  /** Phone: how many chats wait on the user (`WaitingStatus` compact). */
  waiting?: React.ReactNode;
  /** The chat list's toggle, shown while the list is collapsed. */
  onShowList?: () => void;
}

/**
 * The open chat's header: its title, its state, the goals proven, the Details
 * button and one ⋯ menu with everything else. On a phone it is a back chevron,
 * the title on a line of its own with the state under it, what waits on the
 * user, and ⋯, which opens the Details with the same actions at their foot.
 */
export function ChatHeader(props: ChatHeaderProps): React.JSX.Element {
  const {
    label,
    waiting = null,
    status,
    awaiting = null,
    lastActivityAt,
    systemKind = null,
    systemSource = null,
    detailsOpen = false,
    onToggleDetails,
    waits = NO_WAITS,
    activity = null,
    archived = false,
    deciding = false,
    awaitingReply = false,
    onUnarchive,
    proof = null,
    onOpenGoals,
    onBack,
    backLabel = 'chats',
    onShowList,
  } = props;
  const phone = useNarrowViewport();
  const pill = pillReadingOf({
    status,
    awaiting,
    archived,
    deciding,
    awaitingReply,
    waits,
    activity,
  });
  const flagBeside = flagBesideOf(status, deciding, archived);
  const { groups, pick, textAction, pickSystemAction, confirm } =
    useHeaderActions(props, false);
  const menuTrigger = React.useRef<HTMLButtonElement | null>(null);
  const [menuOpen, setMenuOpen] = React.useState(false);

  const backButton =
    onBack === undefined ? null : (
      <HeaderIconButton
        icon={ChevronLeft}
        label={`Back to ${backLabel}`}
        slot="chat-back"
        onPress={onBack}
      />
    );

  if (phone) {
    return (
      <header
        data-slot="chat-header"
        className="flex h-[56px] shrink-0 items-center gap-[12px] border-b border-border px-[12px]">
        {backButton}
        <div className="flex min-w-0 flex-1 flex-col">
          <h2 className="min-w-0 truncate text-[16px]/[22px] font-semibold text-foreground">
            {label}
          </h2>
          <div className="flex h-[20px] min-w-0 items-center text-[13px]/[20px] text-muted-foreground">
            <PhoneStatusLine
              pill={pill}
              standing={{ ...waits, status, awaiting, activity }}
              flagBeside={flagBeside}
              proof={proof}
              lastActivityAt={lastActivityAt}
            />
          </div>
        </div>
        {waiting}
        {archived && onUnarchive !== undefined ? (
          <HeaderIconButton
            icon={ArchiveRestore}
            label="Unarchive"
            onPress={onUnarchive}
          />
        ) : null}
        {onToggleDetails === undefined ? null : (
          <HeaderIconButton
            icon={Ellipsis}
            label="Details and actions"
            slot="chat-header-menu"
            glyphClass="size-[20px]"
            onPress={onToggleDetails}
          />
        )}
      </header>
    );
  }

  return (
    <header
      data-slot="chat-header"
      className={cn(
        '@container flex h-[46px] shrink-0 items-center gap-[10px] border-b border-border pr-[12px]',
        onShowList === undefined && backButton === null
          ? 'pl-[20px]'
          : 'pl-[8px]',
      )}>
      {onShowList === undefined ? null : (
        <HeaderIconButton
          icon={PanelLeft}
          label="Show chats"
          onPress={onShowList}
        />
      )}
      {backButton}
      <div
        data-slot="chat-header-lead"
        className="flex min-w-0 flex-1 items-center gap-[10px]">
        {systemKind === null ? null : (
          <Tag
            variant="neutral"
            data-slot="system-chat-kind"
            className="shrink-0 @max-[560px]:hidden">
            System · {systemKind}
          </Tag>
        )}
        <h2
          title={label}
          className="min-w-0 truncate text-[14px] font-semibold text-foreground">
          {label}
        </h2>
        <ThreadStatusPill reading={pill} lastActivityAt={lastActivityAt} />
        {flagBeside ? (
          <ThreadStatusPill
            reading={DECIDING_BESIDE_PILL}
            lastActivityAt={lastActivityAt}
            slot="thread-flag"
          />
        ) : null}
        {proof === null ? null : (
          <button
            type="button"
            data-slot="chat-header-proof"
            title={proofHeadline(proof)}
            aria-label={proofHeadline(proof)}
            onClick={onOpenGoals}
            className="flex h-[24px] shrink-0 cursor-pointer items-center gap-[5px] rounded-md px-[4px] text-[12px] whitespace-nowrap text-muted-foreground transition-colors duration-fast focus-outline is-hover:bg-accent">
            <ProofGlyph state={proof.state} />
            <b className="font-semibold text-foreground tabular-nums">
              {proof.proven}/{proof.counted}
            </b>
            <span className="@max-[640px]:hidden">proven</span>
          </button>
        )}
      </div>
      <div
        data-slot="chat-header-aside"
        className="flex shrink-0 items-center gap-[6px]">
        {systemSource !== null ? (
          <Button
            type="button"
            variant="secondary"
            size="sm"
            data-slot="system-source-chip"
            title={`Open ${systemSource.label}`}
            aria-label={`${systemSource.prefix}: ${systemSource.label}`}
            onClick={systemSource.onOpen}>
            <Undo2 aria-hidden="true" />
            {systemSource.action}
          </Button>
        ) : textAction === null ? null : (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            data-slot="system-chat-action"
            title={textAction.title}
            onClick={() => pickSystemAction(textAction)}>
            <textAction.icon aria-hidden="true" className="size-3.5" />
            {textAction.label}
          </Button>
        )}
        {archived && onUnarchive !== undefined ? (
          <Button type="button" variant="secondary" onClick={onUnarchive}>
            <ArchiveRestore aria-hidden="true" />
            Unarchive
          </Button>
        ) : null}
        {onToggleDetails === undefined ? null : (
          <HeaderIconButton
            icon={PanelRight}
            label="Details"
            pressed={detailsOpen}
            onPress={onToggleDetails}
          />
        )}
        {groups.length === 0 ? null : (
          <span className="relative inline-flex shrink-0">
            <Button
              ref={menuTrigger}
              type="button"
              variant="ghost"
              size="icon"
              title="More actions"
              aria-label="More actions"
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              data-slot="chat-header-menu"
              onClick={() => setMenuOpen(true)}
              className="size-[28px] rounded-md">
              <Ellipsis aria-hidden="true" className="size-[16px]" />
            </Button>
            <Menu
              open={menuOpen}
              whole
              groups={groups}
              align="end"
              side="bottom"
              triggerRef={menuTrigger}
              onSelect={(value) => {
                setMenuOpen(false);
                pick(value);
              }}
              onClose={() => setMenuOpen(false)}
            />
          </span>
        )}
      </div>
      {confirm}
    </header>
  );
}

/** The state on the phone header's second line: what it has no room for goes from the end. */
function PhoneStatusLine({
  pill,
  standing,
  flagBeside,
  proof,
  lastActivityAt,
}: {
  pill: PillReading;
  standing: Parameters<typeof threadStatusPhrase>[0];
  flagBeside: boolean;
  proof: ProofCount | null;
  lastActivityAt: string;
}): React.JSX.Element {
  const now = useMinuteNow();
  const saysStanding = pill.label === threadStatusPhrase(standing);
  const word = saysStanding
    ? (threadStatusShortPhrase(standing) ?? pill.label)
    : (pill.shortLabel ?? pill.label);
  const reading: PillReading = {
    ...pill,
    icon:
      saysStanding &&
      !isSilent(standing) &&
      standing.status === 'needs-input' &&
      standing.awaiting === 'approval'
        ? ShieldQuestion
        : pill.icon,
  };
  return (
    <div
      data-slot="chat-header-status-line"
      className="flex h-[20px] min-w-0 flex-wrap items-center gap-x-[4px] overflow-hidden">
      <span className="flex h-[20px] max-w-full min-w-0 items-center gap-[4px]">
        <PillGlyph reading={reading} />
        <span
          data-slot="chat-header-status-word"
          title={pill.label}
          className="min-w-0 truncate">
          {flagBeside ? word.replace(/^On (?=\d)/, '') : word}
        </span>
        {flagBeside ? (
          <span
            data-slot="chat-header-flag"
            role="img"
            aria-label={DECIDING_PILL.label}
            title={DECIDING_PILL.label}
            className="flex shrink-0 items-center">
            <Flag
              aria-hidden="true"
              className="size-[12px] shrink-0 text-attention"
            />
          </span>
        ) : null}
      </span>
      {proof === null ? null : (
        <span
          data-slot="chat-header-proof"
          role="img"
          aria-label={proofHeadline(proof)}
          className="flex h-[20px] shrink-0 items-center gap-[4px] whitespace-nowrap tabular-nums">
          ·
          <ProofGlyph state={proof.state} className="size-[12px]" />
          {proof.proven}/{proof.counted}
        </span>
      )}
      {pill.settled ? (
        <span className="h-[20px] shrink-0 whitespace-nowrap">
          · {formatAgo(lastActivityAt, now)}
        </span>
      ) : null}
    </div>
  );
}
