import { GitCommitHorizontal } from 'lucide-react';

import type { CommitAttributionMode } from '../../shared/commit-identity';
import {
  COMMIT_MARKING_CONSEQUENCES,
  COMMIT_MARKING_OPTIONS,
} from '../settings/setting-choices';
import { Select } from './ui/select';
import { useNarrowViewport } from './use-narrow-viewport';

/** A scope's choice: its own mode, or whatever the scope above it resolves to. */
export type CommitMarkingChoice = 'inherit' | CommitAttributionMode;

/** What an inheriting choice reads its value from: the app, or the team's own choice and then the app. */
export type CommitMarkingInheritsFrom = 'app' | 'team';

const LABEL = 'Sign agents’ commits';

const SAME_AS: Record<CommitMarkingInheritsFrom, string> = {
  app: 'Same as Settings',
  team: 'Same as team',
};

const INHERIT_LABEL: Record<CommitMarkingInheritsFrom, string> = {
  app: SAME_AS.app,
  team: 'Same as team or Settings',
};

/** A scope's stored commit marking for a choice: null when it inherits. */
export function ownCommitMarking(
  choice: CommitMarkingChoice,
): CommitAttributionMode | null {
  return choice === 'inherit' ? null : choice;
}

const labelOf = (mode: CommitAttributionMode): string =>
  COMMIT_MARKING_OPTIONS.find((option) => option.id === mode)?.label ?? mode;

const FROM: Record<CommitMarkingInheritsFrom, string> = {
  app: 'Settings → Git & commits',
  team: 'Each team’s own choice, then Settings → Git & commits',
};

/**
 * A project's or a team's own commit marking as a value row: its choice, and
 * behind it the inherited one, Off, Co-author and Author with what each does.
 */
export function CommitMarkingRow({
  value,
  onChange,
  inherited,
  inheritsFrom,
  resolvedBy = inheritsFrom,
}: {
  value: CommitMarkingChoice;
  onChange: (next: CommitMarkingChoice) => void;
  /** What an inheriting scope resolves to; null until it is read. */
  inherited: CommitAttributionMode | null;
  inheritsFrom: CommitMarkingInheritsFrom;
  /** Whose choice `inherited` is; `app` where a team made none of its own. */
  resolvedBy?: CommitMarkingInheritsFrom;
}): React.JSX.Element {
  const phone = useNarrowViewport();
  const same = SAME_AS[resolvedBy];
  return (
    <Select
      variant="row"
      rowLabel={LABEL}
      rowValueUnder
      leadingIcon={<GitCommitHorizontal />}
      aria-label={LABEL}
      value={value}
      triggerLabel={
        value !== 'inherit' ? (
          labelOf(value)
        ) : inherited === null ? (
          same
        ) : phone ? (
          `${same} · ${labelOf(inherited)}`
        ) : (
          <span
            title={`${same} · ${labelOf(inherited)}`}
            className="flex h-[1lh] min-w-0 flex-wrap content-end justify-end overflow-hidden">
            <span className="whitespace-pre">{`${same} · `}</span>
            <span className="whitespace-nowrap">{labelOf(inherited)}</span>
          </span>
        )
      }
      groups={[
        {
          items: [
            {
              value: 'inherit',
              label: INHERIT_LABEL[inheritsFrom],
              subLabel: FROM[inheritsFrom],
            },
            ...COMMIT_MARKING_OPTIONS.map((option) => ({
              value: option.id,
              label: option.label,
              subLabel: COMMIT_MARKING_CONSEQUENCES[option.id],
              title: COMMIT_MARKING_CONSEQUENCES[option.id],
            })),
          ],
        },
      ]}
      onValueChange={(next) => {
        if (next !== value) {
          onChange(next as CommitMarkingChoice);
        }
      }}
    />
  );
}
