import { SlidersHorizontal } from 'lucide-react';

import { Button } from '../components/ui/button';

/**
 * The way on from a member's failed turn in a team run — a spent usage limit,
 * a lapsed sign-in, a model that no longer answers: run it on another CLI,
 * model or profile, from its next turn.
 */
export function ChangeMemberSettingsAction({
  onOpen,
}: {
  onOpen: () => void;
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
      <span className="min-w-0 flex-1 wrap-anywhere max-sm:basis-full">
        For this run only; the conversation carries on.
      </span>
    </div>
  );
}
