import { X } from 'lucide-react';
import * as React from 'react';
import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import { Button } from './ui/button';
import { PHONE_TOUCH_REACH_CLASS } from './ui/touch-reach';
import { cn } from './ui/utils';
import { useLatestCallback } from './use-latest-callback';

export const DEFAULT_ACTION_NOTICE_MS = 8_000;
const NOTICE_LEAVE_MS = 120;

export interface ActionNoticeAction {
  label: string;
  onAction: () => void;
}

/**
 * A compact notice: an icon, a title and a detail line, each on one line (the
 * detail wraps on a phone), at most one quiet action and a close control. It withdraws itself after
 * `durationMs`, and the countdown pauses while the pointer is over it.
 */
export interface ActionNoticeProps {
  icon: React.ReactNode;
  title: string;
  detail?: string;
  /** The detail line's tooltip; the line itself when absent. */
  detailHint?: string;
  action?: ActionNoticeAction;
  durationMs?: number;
  onDismiss: () => void;
  className?: string;
}

export function ActionNotice({
  icon,
  title,
  detail,
  detailHint,
  action,
  durationMs = DEFAULT_ACTION_NOTICE_MS,
  onDismiss,
  className,
}: ActionNoticeProps): React.JSX.Element {
  const [hovered, setHovered] = useState(false);
  const remaining = useRef(durationMs);
  const dismiss = useLatestCallback(() => onDismiss(), [onDismiss]);

  useEffect(() => {
    if (hovered) {
      return;
    }
    const started = Date.now();
    const timer = setTimeout(dismiss, remaining.current);
    return () => {
      clearTimeout(timer);
      remaining.current = Math.max(
        0,
        remaining.current - (Date.now() - started),
      );
    };
  }, [hovered, dismiss]);

  return (
    <div
      role="status"
      data-slot="action-notice"
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      className={cn(
        'flex max-w-[420px] animate-notice-in items-center gap-[10px] rounded-card bg-accent py-[7px] pr-[7px] pl-[12px] text-foreground shadow-[0_0_0_1px_var(--border),0_12px_32px_rgb(0_0_0/0.3)]',
        className,
      )}>
      <span
        aria-hidden
        data-slot="action-notice-icon"
        className="flex shrink-0 items-center justify-center text-muted-foreground [&_svg]:size-[14px]">
        {icon}
      </span>
      <div className="min-w-0 flex-1">
        <p
          data-slot="action-notice-title"
          title={title}
          className="m-0 truncate text-[13px] font-medium">
          {title}
        </p>
        {detail === undefined ? null : (
          <p
            data-slot="action-notice-detail"
            title={detailHint ?? detail}
            className="m-0 truncate text-[12px]/[16px] text-muted-foreground max-sm:line-clamp-3 max-sm:wrap-break-word max-sm:whitespace-normal">
            {detail}
          </p>
        )}
      </div>
      {action === undefined ? null : (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-[26px] shrink-0 text-foreground"
          onClick={action.onAction}>
          {action.label}
        </Button>
      )}
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className={cn('shrink-0', PHONE_TOUCH_REACH_CLASS)}
        aria-label="Dismiss"
        title="Dismiss"
        onClick={onDismiss}>
        <X className="size-[14px]" />
      </Button>
    </div>
  );
}

export type ActionNoticeInput = Omit<
  ActionNoticeProps,
  'onDismiss' | 'className'
> & {
  /** Called when the notice withdraws itself: by its timer, its close control or its action. */
  onClose?: () => void;
};

export type NoticeInput = ActionNoticeInput & { id?: string };

export interface NoticeApi {
  show: (notice: NoticeInput) => void;
  dismiss: (id: string) => void;
}

interface NoticeControls extends NoticeApi {
  close: (seq: number) => void;
  /** Hands the notice to a host drawn over the page's own until the returned call. */
  cover: () => () => void;
}

interface ShownNotice {
  seq: number;
  id: string | undefined;
  notice: ActionNoticeInput;
  closing: boolean;
  /** Bumped when the same id is shown again, so its countdown starts over. */
  version: number;
}

const NoticeControlsContext = createContext<NoticeControls | null>(null);
const ShownNoticeContext = createContext<ShownNotice | null>(null);
const NoticeCoveredContext = createContext(false);
const NO_NOTICES: NoticeApi = {
  show: () => undefined,
  dismiss: () => undefined,
};

/**
 * Owns the one in-app notice on screen. Mount it once above the page; the
 * notice then floats over whatever <NoticeHost /> is placed in.
 */
export function NoticeHostProvider({
  children,
}: {
  children: React.ReactNode;
}): React.JSX.Element {
  const [shown, setShown] = useState<ShownNotice | null>(null);
  const [covers, setCovers] = useState(0);
  const shownRef = useRef<ShownNotice | null>(null);
  shownRef.current = shown;
  const lastSeq = useRef(0);
  const [controls] = useState<NoticeControls>(() => ({
    cover: () => {
      setCovers((count) => count + 1);
      return () => setCovers((count) => count - 1);
    },
    show: (notice) => {
      lastSeq.current += 1;
      const seq = lastSeq.current;
      const current = shownRef.current;
      const sameNotice =
        current !== null &&
        notice.id !== undefined &&
        current.id === notice.id &&
        !current.closing;
      if (current !== null && !current.closing && !sameNotice) {
        current.notice.onClose?.();
      }
      setShown((prev) =>
        prev !== null &&
        notice.id !== undefined &&
        prev.id === notice.id &&
        !prev.closing
          ? { ...prev, notice, version: prev.version + 1 }
          : { seq, id: notice.id, notice, closing: false, version: 0 },
      );
    },
    dismiss: (id) => {
      setShown((prev) =>
        prev !== null && prev.id === id && !prev.closing
          ? { ...prev, closing: true }
          : prev,
      );
    },
    close: (seq) => {
      setShown((prev) =>
        prev !== null && prev.seq === seq && !prev.closing
          ? { ...prev, closing: true }
          : prev,
      );
    },
  }));
  const leavingSeq = shown !== null && shown.closing ? shown.seq : null;

  useEffect(() => {
    if (leavingSeq === null) {
      return;
    }
    const timer = setTimeout(() => {
      setShown((prev) =>
        prev !== null && prev.seq === leavingSeq && prev.closing ? null : prev,
      );
    }, NOTICE_LEAVE_MS);
    return () => clearTimeout(timer);
  }, [leavingSeq]);

  return (
    <NoticeControlsContext.Provider value={controls}>
      <ShownNoticeContext.Provider value={shown}>
        <NoticeCoveredContext.Provider value={covers > 0}>
          {children}
        </NoticeCoveredContext.Provider>
      </ShownNoticeContext.Provider>
    </NoticeControlsContext.Provider>
  );
}

/** Show or dismiss the in-app notice. Outside a provider it does nothing. */
export function useNotice(): NoticeApi {
  const controls = useContext(NoticeControlsContext);
  return useMemo<NoticeApi>(
    () =>
      controls === null
        ? NO_NOTICES
        : { show: controls.show, dismiss: controls.dismiss },
    [controls],
  );
}

/** The notice on screen, drawn bottom-centre over its positioned parent without moving anything, and above a phone's row of actions that carries `data-notice-above`. */
export function NoticeHost(): React.JSX.Element | null {
  return useContext(NoticeCoveredContext) ? null : (
    <HostedNotice className="bottom-4 [main:has([data-notice-above])_&]:bottom-[81px]" />
  );
}

/**
 * The notice at the top of a surface that covers the page, a phone's full
 * window, in place of the page's own host while this is mounted: at the bottom
 * it would lie on the surface's message box.
 */
export function CoveringNoticeHost(): React.JSX.Element | null {
  const controls = useContext(NoticeControlsContext);
  useLayoutEffect(() => controls?.cover(), [controls]);
  return <HostedNotice className="top-2" />;
}

function HostedNotice({
  className,
}: {
  className: string;
}): React.JSX.Element | null {
  const shown = useContext(ShownNoticeContext);
  const controls = useContext(NoticeControlsContext);
  if (shown === null || controls === null) {
    return null;
  }
  const { seq, notice, closing, version } = shown;
  const close = (): void => {
    if (closing) {
      return;
    }
    notice.onClose?.();
    controls.close(seq);
  };
  const noticeAction = notice.action;
  const action =
    noticeAction === undefined
      ? undefined
      : {
          label: noticeAction.label,
          onAction: () => {
            noticeAction.onAction();
            close();
          },
        };

  return (
    <div
      data-slot="notice-host"
      className={cn(
        'pointer-events-none absolute inset-x-0 z-40 flex justify-center',
        className,
      )}>
      <div
        key={seq}
        className={cn(
          'pointer-events-auto max-w-[calc(100%-16px)] min-w-0',
          closing && 'pointer-events-none animate-fade-out',
        )}>
        <ActionNotice
          key={version}
          icon={notice.icon}
          title={notice.title}
          detail={notice.detail}
          detailHint={notice.detailHint}
          action={action}
          durationMs={notice.durationMs}
          onDismiss={close}
        />
      </div>
    </div>
  );
}
