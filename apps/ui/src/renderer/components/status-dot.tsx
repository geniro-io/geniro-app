import { cn } from './ui/utils';

export type StatusTone = 'ok' | 'info' | 'warn' | 'bad' | 'unknown';

const DOT = {
  ok: 'bg-success',
  info: 'bg-info',
  warn: 'bg-attention',
  bad: 'bg-destructive',
  unknown: 'bg-hint',
} as const satisfies Record<StatusTone, string>;

const WORD = {
  ok: 'text-muted-foreground',
  info: 'text-muted-foreground',
  warn: 'text-attention',
  bad: 'text-muted-foreground',
  unknown: 'text-muted-foreground',
} as const satisfies Record<StatusTone, string>;

/**
 * A 6px status circle — the one implementation of the coloured-dot pattern
 * (CLI detection, daemon connection, run state), so ok/info/warn/bad/unknown read the
 * same across the app. With `word`, the dot stands beside its state in words on
 * one line, and the word takes the tone's text colour.
 */
export function StatusDot({
  tone,
  label,
  word,
  className,
}: {
  tone: StatusTone;
  /** The state in words, announced and shown on hover, where no word stands beside the dot. */
  label?: string;
  /** The state in words, drawn beside the dot; replaces `label`. */
  word?: string;
  className?: string;
}): React.JSX.Element {
  if (word !== undefined) {
    return (
      <span
        data-slot="status-dot"
        data-tone={tone}
        className={cn(
          'inline-flex max-w-full min-w-0 items-center gap-[6px] whitespace-nowrap text-[12px]/[16px]',
          WORD[tone],
          className,
        )}>
        <span
          aria-hidden="true"
          className={cn('size-[6px] shrink-0 rounded-full', DOT[tone])}
        />
        <span className="min-w-0 truncate">{word}</span>
      </span>
    );
  }
  return (
    <span
      data-slot="status-dot"
      data-tone={tone}
      {...(label === undefined
        ? { 'aria-hidden': true }
        : { role: 'img', 'aria-label': label, title: label })}
      className={cn(
        'inline-block size-[6px] rounded-full',
        DOT[tone],
        className,
      )}
    />
  );
}
