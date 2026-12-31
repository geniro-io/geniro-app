import { Ban, Check, type LucideIcon, Minus, X } from 'lucide-react';

import { Row } from '../components/ui/row';
import { Skeleton } from '../components/ui/skeleton';
import { cn } from '../components/ui/utils';
import { OUTCOME_TONES } from './charts/chart-theme';
import { formatCount } from './stats-format';

export interface OutcomePart {
  id: string;
  /** The words after its count. */
  label: string;
  count: number;
  icon: LucideIcon;
  /** From `OUTCOME_TONES`. */
  color: string;
  glyph: string;
  /** Left out of the words at zero. */
  optional?: boolean;
}

/** How chats ended, in the words every page uses for it. */
export function chatEndingParts({
  done,
  partial,
  failed,
  abandoned,
}: {
  done: number;
  partial: number;
  failed: number;
  abandoned: number;
}): OutcomePart[] {
  return [
    {
      id: 'done',
      label: 'done',
      count: done,
      icon: Check,
      ...OUTCOME_TONES.done,
    },
    {
      id: 'partial',
      label: 'partial',
      count: partial,
      icon: Minus,
      ...OUTCOME_TONES.partial,
    },
    {
      id: 'failed',
      label: 'failed',
      count: failed,
      icon: X,
      ...OUTCOME_TONES.failed,
    },
    {
      id: 'abandoned',
      label: 'abandoned',
      count: abandoned,
      icon: Ban,
      ...OUTCOME_TONES.abandoned,
      optional: true,
    },
  ];
}

/**
 * What a count is made of: one bar cut into its parts, and each part in words.
 * `steady` keeps one height whatever the counts are, and while they are on
 * their way: every part is named, a zero one too, in two columns or on one line.
 */
export function OutcomeBar({
  parts,
  steady = false,
  loading = false,
}: {
  parts: readonly OutcomePart[];
  steady?: boolean;
  loading?: boolean;
}): React.JSX.Element {
  const body = (
    <>
      <div
        data-slot="outcome-bar"
        className={cn(
          'mb-[10px] flex h-[10px] gap-[2px] overflow-hidden rounded-[5px]',
          steady &&
            parts.every((part) => part.count === 0) &&
            'bg-foreground/5',
        )}>
        {parts
          .filter((part) => part.count > 0)
          .map((part) => (
            <i
              key={part.id}
              data-outcome={part.id}
              style={{
                flex: `${part.count} 1 0%`,
                backgroundColor: part.color,
              }}
              className="block h-full"
            />
          ))}
      </div>
      <Row
        gap={2.5}
        className={cn(
          'flex-wrap gap-y-[4px] text-[12px] text-muted-foreground max-sm:text-[13px]',
          steady &&
            'grid grid-cols-[auto_auto] justify-start gap-x-[20px] whitespace-nowrap @[540px]:flex @[540px]:flex-nowrap @[540px]:gap-x-[10px]',
        )}>
        {parts
          .filter((part) => steady || part.optional !== true || part.count > 0)
          .map((part) => (
            <span
              key={part.id}
              data-outcome={part.id}
              className="inline-flex items-center gap-[6px]">
              <part.icon
                aria-hidden="true"
                className={cn('size-[12px]', part.glyph)}
              />
              {loading ? (
                <Skeleton className="w-[16px]" />
              ) : (
                formatCount(part.count)
              )}{' '}
              {part.label}
            </span>
          ))}
      </Row>
    </>
  );
  return steady ? <div className="@container">{body}</div> : body;
}
