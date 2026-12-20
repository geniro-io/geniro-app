import { SlidersHorizontal } from 'lucide-react';

import { Button } from '../components/ui/button';
import { formatContinueTime } from './composer-shelf';

/**
 * The ways on from a member's failed turn in a team run — a spent usage limit,
 * a lapsed sign-in, a model that no longer answers: run it on another CLI,
 * model or profile from its next turn, or, where geniro promised it, wait for
 * the usage limit to reset and have its turn started again then.
 */
export function ChangeMemberSettingsAction({
  onOpen,
  continuesAt = null,
  now = Date.now(),
}: {
  onOpen: () => void;
  continuesAt?: number | null;
  now?: number;
}): React.JSX.Element {
  return (
    <div
      data-slot="change-member-settings"
      className="flex min-w-0 flex-wrap items-center gap-x-[10px] gap-y-[6px] text-[12px] text-muted-foreground">
      <Button
        type="button"
        variant="outline"
        size="sm"
        title="Run this agent on another CLI, model or profile for this run, from its next turn"
        onClick={onOpen}
        className="max-sm:h-touch max-sm:w-full max-sm:rounded-[11px] max-w-full max-sm:text-[15px]">
        <SlidersHorizontal className="size-3.5 shrink-0" />
        <span className="min-w-0 truncate leading-normal">
          Change CLI, model or profile
        </span>
      </Button>
      <span
        data-slot="change-member-settings-note"
        className="min-w-0 flex-1 wrap-anywhere max-sm:basis-full">
        {continuesAt === null
          ? 'For this run only; the conversation carries on.'
          : `Or wait: geniro starts it again at ${formatContinueTime(continuesAt, now)}, when the usage limit resets. The conversation carries on either way.`}
      </span>
    </div>
  );
}
