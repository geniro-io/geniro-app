import {
  Check,
  CircleAlert,
  LogIn,
  type LucideIcon,
  Minus,
  TriangleAlert,
} from 'lucide-react';

import type { McpTone } from './mcp-server-labels';
import { Spinner } from './ui/spinner';
import { cn } from './ui/utils';

const MARK = {
  ok: { icon: Check, ink: 'text-success', word: '' },
  fixed: { icon: Check, ink: 'text-success', word: 'text-success' },
  info: { icon: Minus, ink: '', word: '' },
  warn: { icon: CircleAlert, ink: 'text-attention', word: 'text-attention' },
  sign_in: { icon: LogIn, ink: 'text-attention', word: 'text-attention' },
  bad: {
    icon: TriangleAlert,
    ink: 'text-destructive',
    word: 'text-destructive',
  },
  unknown: { icon: Minus, ink: 'text-hint', word: '' },
} as const satisfies Record<
  Exclude<McpTone, 'busy'>,
  { icon: LucideIcon; ink: string; word: string }
>;

/** The mark of a connection's state alone, or a spinner while something runs. */
export function McpStatusMark({ tone }: { tone: McpTone }): React.JSX.Element {
  const mark = tone === 'busy' ? null : MARK[tone];
  return mark === null ? (
    <Spinner className="size-[13px]" />
  ) : (
    <mark.icon aria-hidden="true" className={cn('size-[13px]', mark.ink)} />
  );
}

/**
 * A connection's state in words behind its mark, or a spinner while something
 * runs (a check, a sign-in). A `note` after it is where the connection works
 * or comes from, never a second state.
 */
export function McpStatusWord({
  tone,
  word,
  note = null,
  noteClassName,
  className,
  wrap = false,
}: {
  tone: McpTone;
  word: string;
  note?: React.ReactNode;
  noteClassName?: string;
  className?: string;
  wrap?: boolean;
}): React.JSX.Element {
  const mark = tone === 'busy' ? null : MARK[tone];
  return (
    <span
      role={tone === 'busy' ? 'status' : undefined}
      data-slot="mcp-status-word"
      data-tone={tone}
      className={cn(
        'flex min-w-0 items-start gap-[6px] text-[12.5px] leading-[18px] text-muted-foreground max-sm:text-[13.5px] max-sm:leading-[20px]',
        className,
      )}>
      <span className="flex h-[18px] shrink-0 items-center max-sm:h-[20px]">
        <McpStatusMark tone={tone} />
      </span>
      <span
        className={cn(
          'min-w-0',
          wrap
            ? 'wrap-anywhere'
            : 'truncate max-sm:whitespace-normal max-sm:wrap-anywhere',
        )}>
        <span className={mark?.word}>{word}</span>
        {note === null ? null : (
          <span className={noteClassName}> · {note}</span>
        )}
      </span>
    </span>
  );
}
