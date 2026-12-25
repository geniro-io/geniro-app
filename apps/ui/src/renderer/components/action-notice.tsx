import { X } from 'lucide-react';
import * as React from 'react';
import {
  createContext,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import { Button } from './ui/button';
import { focusHomeIfLost, focusOnNothing } from './ui/return-focus';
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

/** Focus a leaving notice held goes to the surface it floated over, else to the page. */
function useFocusBackToSurface(
  noticeRef: React.RefObject<HTMLElement | null>,
): void {
  useLayoutEffect(() => {
    const notice = noticeRef.current;
    const surface = notice?.closest<HTMLElement>('[tabindex="-1"]') ?? null;
    return () => {
      if (notice?.contains(document.activeElement) !== true) {
        return;
      }
      queueMicrotask(() => {
        if (surface?.isConnected && focusOnNothing(document.activeElement)) {
          surface.focus({ preventScroll: true });
        }
        focusHomeIfLost();
      });
    };
  }, [noticeRef]);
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
  const noticeRef = useRef<HTMLDivElement | null>(null);
  useFocusBackToSurface(noticeRef);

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
      ref={noticeRef}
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
  /** Hands the notice to the host named `id`, drawn over the others, until the returned call. */
  cover: (id: string) => () => void;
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
/** The covering host drawn last, which holds the notice; null while only the page's own is there. */
const TopCoverContext = createContext<string | null>(null);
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
  const [covers, setCovers] = useState<readonly string[]>([]);
  const shownRef = useRef<ShownNotice | null>(null);
  shownRef.current = shown;
  const lastSeq = useRef(0);
  const [controls] = useState<NoticeControls>(() => ({
    cover: (id) => {
      setCovers((ids) => [...ids, id]);
      return () => setCovers((ids) => ids.filter((each) => each !== id));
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
        <TopCoverContext.Provider value={covers.at(-1) ?? null}>
          {children}
        </TopCoverContext.Provider>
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
  return useContext(TopCoverContext) !== null ? null : (
    <HostedNotice className="bottom-4 [main:has([data-notice-above])_&]:bottom-[81px]" />
  );
}

/**
 * The notice inside a surface that covers the page (a phone's full window, a
 * dialog), in place of the hosts under it while this is mounted. At the top by
 * default, since at the bottom it would lie on a window's message box;
 * `className` places it elsewhere in its positioned parent.
 */
export function CoveringNoticeHost({
  className = 'top-2',
}: {
  className?: string;
}): React.JSX.Element | null {
  const controls = useContext(NoticeControlsContext);
  const id = useId();
  useLayoutEffect(() => controls?.cover(id), [controls, id]);
  return useContext(TopCoverContext) === id ? (
    <HostedNotice className={className} />
  ) : null;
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
