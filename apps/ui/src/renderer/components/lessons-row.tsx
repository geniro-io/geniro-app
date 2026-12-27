import { Sparkles } from 'lucide-react';

import type { LessonsMode } from '../../shared/contracts';
import { Select } from './ui/select';

/** A scope's choice: its own value, or whatever the scope above it resolves to. */
export type LessonsChoice = 'inherit' | 'on' | 'off';

/** Where an Inherit choice reads its value from. */
export type LessonsInheritsFrom = 'app' | 'project';

const CHOICES: readonly { id: LessonsChoice; label: string }[] = [
  { id: 'inherit', label: 'Inherit' },
  { id: 'on', label: 'On' },
  { id: 'off', label: 'Off' },
];

const FROM: Record<LessonsInheritsFrom, string> = {
  app: 'The app setting',
  project: 'The project’s choice, then the app setting',
};

const ON_MEANS =
  'Suggests lessons to remember when a chat that went wrong is archived';

const LESSONS_APP_OFF_REASON =
  'Off in Settings → Memory — turn it on there first';

const LABEL = 'Learn from finished chats';

/** A scope's stored lessons value for a choice: null when it inherits. */
export function ownLessonsValue(choice: LessonsChoice): 'on' | 'off' | null {
  return choice === 'inherit' ? null : choice;
}

/** A project's or a team's own lessons setting as a value row, with Inherit, On and Off behind it. Locked while the app's own setting is Off. */
export function LessonsRow({
  value,
  onChange,
  appMode,
  inheritsFrom,
}: {
  value: LessonsChoice;
  onChange: (next: LessonsChoice) => void;
  /** The app's lessons mode from Settings; null until it is read. */
  appMode: LessonsMode | null;
  inheritsFrom: LessonsInheritsFrom;
}): React.JSX.Element {
  const off = appMode === 'off';
  const inherited =
    inheritsFrom === 'project'
      ? 'As the project'
      : appMode === null
        ? 'Inherit'
        : 'On';
  return (
    <Select
      variant="row"
      rowLabel={LABEL}
      leadingIcon={<Sparkles />}
      aria-label={LABEL}
      title={off ? LESSONS_APP_OFF_REASON : undefined}
      disabled={off}
      value={value}
      triggerLabel={
        off
          ? 'Off in Settings'
          : value === 'inherit'
            ? inherited
            : CHOICES.find((choice) => choice.id === value)!.label
      }
      groups={[
        {
          items: CHOICES.map((choice) => ({
            value: choice.id,
            label: choice.label,
            ...(choice.id === 'off'
              ? {}
              : {
                  subLabel: choice.id === 'on' ? ON_MEANS : FROM[inheritsFrom],
                }),
          })),
        },
      ]}
      onValueChange={(next) => {
        if (next !== value) {
          onChange(next as LessonsChoice);
        }
      }}
    />
  );
}
