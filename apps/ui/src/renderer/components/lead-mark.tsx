import { Zap } from 'lucide-react';

import { Tag } from './ui/tag';
import { cn } from './ui/utils';

/** What the lead mark tells a reader, on every surface that carries it. */
export const LEAD_TITLE = 'Takes your messages and calls the other members';

/** A face's hover text when it is the lead. */
export function leadFaceTitle(name: string): string {
  return `${name} — lead`;
}

/** A team's lead, as a label on a row: the bolt and the word. */
export function LeadTag(): React.JSX.Element {
  return (
    <Tag icon={<Zap />} title={LEAD_TITLE}>
      lead
    </Tag>
  );
}

/** The same mark on a face: a small bolt on its lower-right edge, ringed off the avatar. */
export function LeadBadge({
  className,
}: {
  className?: string;
}): React.JSX.Element {
  return (
    <span
      aria-hidden="true"
      data-slot="lead-badge"
      className={cn(
        'absolute -right-[4px] -bottom-[4px] flex size-[12px] items-center justify-center rounded-full bg-primary text-primary-foreground ring-[1.5px] ring-background',
        className,
      )}>
      <Zap className="size-[8px]" />
    </span>
  );
}
