import { CircleCheck, CircleStop, CircleX } from 'lucide-react';

import { cn } from '../components/ui/utils';

/**
 * How a turn ended, as the quiet left-aligned line that closes it: a glyph in
 * its state's hue, and the words and figures in hint ink. The one coloured
 * block of a transcript is the failure block, not this line.
 */
export type TurnEndTone = 'done' | 'stopped' | 'failed';

const ICON: Record<TurnEndTone, React.JSX.Element> = {
  done: <CircleCheck aria-hidden className="size-3.5 shrink-0 text-success" />,
  stopped: <CircleStop aria-hidden className="size-3.5 shrink-0 text-hint" />,
  failed: (
    <CircleX aria-hidden className="size-3.5 shrink-0 text-destructive" />
  ),
};

export function TurnEndLine({
  tone,
  title,
  children,
  className,
}: {
  tone: TurnEndTone;
  title?: string;
  children: React.ReactNode;
  className?: string;
}): React.JSX.Element {
  return (
    <div
      data-slot="turn-end"
      data-tone={tone}
      title={title}
      className={cn(
        'flex min-w-0 items-center gap-[7px] text-[12px] text-hint',
        className,
      )}>
      {ICON[tone]}
      <span className="min-w-0 truncate">{children}</span>
    </div>
  );
}
