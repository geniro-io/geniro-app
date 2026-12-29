import { formatContinueTime } from './composer-shelf';
import { RunMemberChip } from './run-member-chip';

/**
 * The ways on from a member's failed turn in a team run — a spent usage limit,
 * a lapsed sign-in, a model that no longer answers: the member's own chip,
 * whose popover runs it on another CLI, model or profile from its next turn,
 * or, where geniro promised it, wait for the usage limit to reset and have its
 * turn started again then.
 */
export function ChangeMemberSettingsAction({
  memberId,
  resetsAt = null,
  now = Date.now(),
}: {
  memberId: string;
  resetsAt?: number | null;
  now?: number;
}): React.JSX.Element {
  return (
    <div
      data-slot="change-member-settings"
      className="flex min-w-0 flex-wrap items-center gap-x-[10px] gap-y-[6px] text-[12px] text-muted-foreground">
      <RunMemberChip memberId={memberId} look="h" className="max-w-full" />
      <span
        data-slot="change-member-settings-note"
        className="min-w-0 flex-1 wrap-anywhere max-sm:basis-full">
        {resetsAt === null
          ? 'Change its agent app, model or account for this chat; the conversation carries on.'
          : `Change its agent app, model or account, or wait: the usage limit resets at ${formatContinueTime(resetsAt, now)}, and Geniro starts it again right after. The conversation carries on either way.`}
      </span>
    </div>
  );
}
