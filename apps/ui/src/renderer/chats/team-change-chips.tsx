import { ShieldAlert } from 'lucide-react';
import { memo } from 'react';

import { Chip } from '../components/ui/chip';
import { cn } from '../components/ui/utils';
import { RUNS_UNASKED_LABEL } from '../teams/member-schema';
import type { ChangeKind, PhrasedChange } from './team-proposal-changes';

const DOT: Record<ChangeKind, string> = {
  added: 'bg-success',
  changed: 'bg-info',
  removed: 'bg-destructive',
};

const SIGN: Record<ChangeKind, string> = {
  added: '+ ',
  changed: '',
  removed: '− ',
};

const KIND_WORD: Record<ChangeKind, string> = {
  added: 'new',
  changed: 'changed',
  removed: 'removed',
};

/** A change as its chip names it: "+ Reviewer", "stage Ship", "Description". */
export function chipText(change: PhrasedChange): string {
  const scope =
    change.scope === 'stage'
      ? 'stage '
      : change.scope === 'block'
        ? 'block '
        : '';
  return `${SIGN[change.kind]}${scope}${change.name}`;
}

/**
 * "What changes": one short chip per member, stage, block or team field a
 * change touches, those that make an agent run unasked first with a shield.
 * Pressing a chip asks the card to bring its row into view.
 */
export const TeamChangeChips = memo(function TeamChangeChips({
  changes,
  onJump,
}: {
  /** In display order. */
  changes: readonly PhrasedChange[];
  onJump: (change: PhrasedChange) => void;
}): React.JSX.Element {
  return (
    <section
      data-slot="team-change-chips"
      className="flex min-w-0 flex-col gap-[6px]">
      <h4 className="m-0 text-[12.5px] font-medium text-foreground">
        What changes
      </h4>
      {changes.length === 0 ? (
        <p className="m-0 text-[12.5px] text-muted-foreground">
          Identical to the saved team
        </p>
      ) : (
        <ul className="m-0 flex list-none flex-wrap gap-[6px] p-0">
          {changes.map((change) => (
            <li key={change.key} className="flex max-w-full min-w-0">
              <Chip asChild interactive look="h" tone="active">
                <button
                  type="button"
                  data-change={change.key}
                  data-to-auto={change.toAuto || undefined}
                  className="h-auto max-w-full min-h-[24px] gap-[5px] rounded-md py-[3px] text-[12px] whitespace-normal is-hover:bg-secondary max-sm:min-h-[32px] max-sm:text-[13.5px]"
                  onClick={() => onJump(change)}>
                  <span
                    aria-hidden="true"
                    className={cn(
                      'size-[6px] shrink-0 rounded-full',
                      change.toAuto ? 'bg-attention' : DOT[change.kind],
                    )}
                  />
                  <span className="min-w-0 break-words">
                    {chipText(change)}
                  </span>
                  <span className="sr-only">
                    {' '}
                    — {KIND_WORD[change.kind]}
                    {change.toAuto
                      ? `, ${RUNS_UNASKED_LABEL.toLowerCase()}`
                      : ''}
                  </span>
                  {change.toAuto ? (
                    <ShieldAlert
                      aria-hidden="true"
                      className="size-[12px] text-warning"
                    />
                  ) : null}
                </button>
              </Chip>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
});
