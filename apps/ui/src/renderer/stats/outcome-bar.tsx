import { Ban, Check, type LucideIcon, Minus, X } from 'lucide-react';

import { Row } from '../components/ui/row';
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

/** What a count is made of: one bar cut into its parts, and each part in words. */
export function OutcomeBar({
  parts,
}: {
  parts: readonly OutcomePart[];
}): React.JSX.Element {
  return (
    <>
      <div
        data-slot="outcome-bar"
        className="mb-[10px] flex h-[10px] gap-[2px] overflow-hidden rounded-[5px]">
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
        className="flex-wrap gap-y-[4px] text-[12px] text-muted-foreground max-sm:text-[13px]">
        {parts
          .filter((part) => part.optional !== true || part.count > 0)
          .map((part) => (
            <span
              key={part.id}
              data-outcome={part.id}
              className="inline-flex items-center gap-[6px]">
              <part.icon
                aria-hidden="true"
                className={cn('size-[12px]', part.glyph)}
              />
              {formatCount(part.count)} {part.label}
            </span>
          ))}
      </Row>
    </>
  );
}
