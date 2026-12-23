import { Sparkles } from 'lucide-react';

import type { LessonsMode } from '../../shared/contracts';
import { SettingsGroup } from './settings-group';
import { SettingsPanel, SettingsPanelRow } from './settings-panel';
import { SegmentedControl } from './ui/segmented-control';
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

const ROW_SUB_LABEL = {
  inherit: 'The app setting',
  on: 'Suggests lessons to remember when a thread that went wrong is archived',
};

const LESSONS_APP_OFF_REASON =
  'Off in Settings → Memory — turn it on there first';

/** A scope's stored lessons value for a choice: null when it inherits. */
export function ownLessonsValue(choice: LessonsChoice): 'on' | 'off' | null {
  return choice === 'inherit' ? null : choice;
}

function appWord(appMode: LessonsMode): string {
  return appMode === 'auto' ? 'on' : 'off';
}

function inheritedLessonsLabel(
  appMode: LessonsMode | null,
  from: LessonsInheritsFrom,
): string {
  if (from === 'project') {
    return appMode === null
      ? 'Inherit, from the project, then the app setting.'
      : `Inherit — the project’s choice, else ${appWord(appMode)} from the app setting.`;
  }
  return appMode === null
    ? 'Inherit, from the app setting.'
    : `Inherit — ${appWord(appMode)}, from the app setting.`;
}

function lessonsHint(from: LessonsInheritsFrom): string {
  const whose = from === 'project' ? 'this team’s' : 'this project’s';
  const inherit =
    from === 'project'
      ? 'Inherit follows the project the chat runs in, then the app setting in Settings → Memory.'
      : 'Inherit follows the app setting in Settings → Memory.';
  return `When you archive a chat that went wrong, a model reads it and suggests up to three lessons to remember.\n\nOn and Off decide it for ${whose} chats. ${inherit}`;
}

function LessonsChoiceControl({
  value,
  onChange,
  disabled = false,
}: {
  value: LessonsChoice;
  onChange: (next: LessonsChoice) => void;
  disabled?: boolean;
}): React.JSX.Element {
  return (
    <SegmentedControl
      ariaLabel="Lessons"
      options={CHOICES}
      value={value}
      disabled={disabled}
      onSelect={(next) => {
        if (next !== value) {
          onChange(next);
        }
      }}
    />
  );
}

/**
 * A project's or a team's own lessons setting as a page group: Inherit, On or
 * Off, what Inherit resolves to, and a "?" saying what a lesson is. Locked
 * while the app's own setting is Off.
 */
export function LessonsGroup({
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
  return (
    <SettingsGroup title="Lessons from threads">
      <SettingsPanel>
        <SettingsPanelRow
          label="Offer a reflection on what went wrong"
          layout="choice"
          hint={lessonsHint(inheritsFrom)}
          description={
            off
              ? LESSONS_APP_OFF_REASON
              : inheritedLessonsLabel(appMode, inheritsFrom)
          }>
          <LessonsChoiceControl
            value={value}
            onChange={onChange}
            disabled={off}
          />
        </SettingsPanelRow>
      </SettingsPanel>
    </SettingsGroup>
  );
}

/** A project's own lessons setting as a value row, with Inherit, On and Off behind it. Locked while the app's own setting is Off. */
export function LessonsRow({
  value,
  onChange,
  appMode,
}: {
  value: LessonsChoice;
  onChange: (next: LessonsChoice) => void;
  /** The app's lessons mode from Settings; null until it is read. */
  appMode: LessonsMode | null;
}): React.JSX.Element {
  const off = appMode === 'off';
  return (
    <Select
      variant="row"
      rowLabel="Reflections"
      leadingIcon={<Sparkles />}
      aria-label="Reflections"
      title={off ? LESSONS_APP_OFF_REASON : undefined}
      disabled={off}
      value={value}
      triggerLabel={
        off
          ? 'Off in Settings'
          : value !== 'inherit'
            ? CHOICES.find((choice) => choice.id === value)!.label
            : appMode === null
              ? 'Inherit'
              : `Inherit · ${appWord(appMode)}`
      }
      groups={[
        {
          items: CHOICES.map((choice) => ({
            value: choice.id,
            label: choice.label,
            ...(choice.id === 'off'
              ? {}
              : { subLabel: ROW_SUB_LABEL[choice.id] }),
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
