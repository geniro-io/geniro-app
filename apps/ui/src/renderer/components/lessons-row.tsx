import { Sparkles } from 'lucide-react';

import type { LessonsMode } from '../../shared/contracts';
import { Select } from './ui/select';

/** A scope's choice: its own value, or whatever the scope above it resolves to. */
export type LessonsChoice = 'inherit' | 'on' | 'off';

/** Where an inheriting choice reads its value from. */
export type LessonsInheritsFrom = 'app' | 'project';

const SAME_AS: Record<LessonsInheritsFrom, { label: string; from: string }> = {
  app: { label: 'Same as Settings', from: 'Settings → Memory' },
  project: {
    label: 'Same as project',
    from: 'The project’s choice, then Settings → Memory',
  },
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

/** A project's or a team's own lessons setting as a value row. Locked while the app's own setting is Off. */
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
  const same = SAME_AS[inheritsFrom];
  const inherited =
    inheritsFrom === 'app' && appMode !== null
      ? `${same.label} · On`
      : same.label;
  return (
    <Select
      variant="row"
      rowLabel={LABEL}
      rowValueUnder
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
            : value === 'on'
              ? 'On'
              : 'Off'
      }
      groups={[
        {
          items: [
            { value: 'inherit', label: same.label, subLabel: same.from },
            { value: 'on', label: 'On', subLabel: ON_MEANS },
            { value: 'off', label: 'Off' },
          ],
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
