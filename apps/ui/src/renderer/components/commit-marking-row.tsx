import { GitCommitHorizontal } from 'lucide-react';

import type { CommitAttributionMode } from '../../shared/commit-identity';
import {
  COMMIT_MARKING_CONSEQUENCES,
  COMMIT_MARKING_OPTIONS,
} from '../settings/setting-choices';
import { Select } from './ui/select';

/** A scope's choice: its own mode, or whatever the scope above it resolves to. */
export type CommitMarkingChoice = 'inherit' | CommitAttributionMode;

/** What an Inherit choice reads its value from: the app, or the team's own choice and then the app. */
export type CommitMarkingInheritsFrom = 'app' | 'team';

/** A scope's stored commit marking for a choice: null when it inherits. */
export function ownCommitMarking(
  choice: CommitMarkingChoice,
): CommitAttributionMode | null {
  return choice === 'inherit' ? null : choice;
}

const labelOf = (mode: CommitAttributionMode): string =>
  COMMIT_MARKING_OPTIONS.find((option) => option.id === mode)?.label ?? mode;

const FROM: Record<CommitMarkingInheritsFrom, string> = {
  app: 'The app setting',
  team: 'Each team’s own choice, then the app setting',
};

/**
 * A project's or a team's own commit marking as a value row: its choice, and
 * behind it Inherit, Off, Co-author and Author with what each does.
 */
export function CommitMarkingRow({
  value,
  onChange,
  inherited,
  inheritsFrom,
}: {
  value: CommitMarkingChoice;
  onChange: (next: CommitMarkingChoice) => void;
  /** What an inheriting scope resolves to; null until it is read. */
  inherited: CommitAttributionMode | null;
  inheritsFrom: CommitMarkingInheritsFrom;
}): React.JSX.Element {
  return (
    <Select
      variant="row"
      rowLabel="Sign agents’ commits"
      leadingIcon={<GitCommitHorizontal />}
      aria-label="Sign agents’ commits"
      value={value}
      triggerLabel={
        value !== 'inherit'
          ? labelOf(value)
          : inherited === null
            ? 'Inherit'
            : labelOf(inherited)
      }
      groups={[
        {
          items: [
            {
              value: 'inherit',
              label: 'Inherit',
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
