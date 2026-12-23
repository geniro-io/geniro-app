import { RotateCcw } from 'lucide-react';

import type { ProfileColor } from '../../shared/contracts';
import { Button } from '../components/ui/button';
import { PHONE_TOUCH_REACH_CLASS } from '../components/ui/touch-reach';
import { cn } from '../components/ui/utils';
import { ProjectDot } from './project-mark';

/**
 * Under a setting a project changed: the project's dot, what the team uses and
 * the press that brings it back. Without `onReset` the difference is not this
 * member's own to put back.
 */
export function TeamValueLine({
  color,
  children,
  resetLabel,
  onReset,
}: {
  color: ProfileColor | null | undefined;
  /** What the team uses, after "Team uses". */
  children: React.ReactNode;
  resetLabel: string;
  onReset?: () => void;
}): React.JSX.Element {
  return (
    <div
      data-slot="team-value"
      className={cn(
        '-mt-[6px] flex min-w-0 items-center justify-end gap-[6px] px-[14px] pb-[9px] text-[12px] text-muted-foreground max-sm:text-[13px]',
        onReset === undefined ? 'min-h-[27px]' : 'pr-[9px]',
      )}>
      <ProjectDot color={color} />
      <span className="min-w-0 truncate max-sm:whitespace-normal">
        Team uses {children}
      </span>
      {onReset === undefined ? null : (
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label={resetLabel}
          title={resetLabel}
          className={cn(
            'size-[24px] shrink-0 text-muted-foreground',
            PHONE_TOUCH_REACH_CLASS,
          )}
          onClick={onReset}>
          <RotateCcw aria-hidden="true" className="size-[14px]" />
        </Button>
      )}
    </div>
  );
}
