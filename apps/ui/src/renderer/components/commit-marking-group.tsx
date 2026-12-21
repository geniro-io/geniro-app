import type { CommitAttributionMode } from '../../shared/commit-identity';
import {
  COMMIT_MARKING_CONSEQUENCES,
  COMMIT_MARKING_OPTIONS,
} from '../settings/setting-choices';
import { SettingsGroup } from './settings-group';
import { SettingsPanel, SettingsPanelRow } from './settings-panel';
import { SegmentedControl } from './ui/segmented-control';
import { useNarrowViewport } from './use-narrow-viewport';

/** A scope's choice: its own mode, or whatever the scope above it resolves to. */
export type CommitMarkingChoice = 'inherit' | CommitAttributionMode;

/** What an Inherit choice reads its value from: the app, or the team's own choice and then the app. */
export type CommitMarkingInheritsFrom = 'app' | 'team';

const CHOICES: readonly { id: CommitMarkingChoice; label: string }[] = [
  { id: 'inherit', label: 'Inherit' },
  ...COMMIT_MARKING_OPTIONS,
];

/** A scope's stored commit marking for a choice: null when it inherits. */
export function ownCommitMarking(
  choice: CommitMarkingChoice,
): CommitAttributionMode | null {
  return choice === 'inherit' ? null : choice;
}

function appLabel(appMode: CommitAttributionMode): string {
  return (
    COMMIT_MARKING_OPTIONS.find((option) => option.id === appMode)?.label ??
    appMode
  );
}

function inheritedLine(
  appMode: CommitAttributionMode | null,
  from: CommitMarkingInheritsFrom,
): string {
  if (from === 'team') {
    return appMode === null
      ? 'Inherit — each team’s choice, else the app setting.'
      : `Inherit — each team’s choice, else ${appLabel(appMode)} from the app setting.`;
  }
  return appMode === null
    ? 'Inherit — the app setting.'
    : `Inherit — ${appLabel(appMode)}, from the app setting.`;
}

function commitMarkingHint(from: CommitMarkingInheritsFrom): string {
  const whose =
    from === 'team'
      ? 'the commits made in this project by any team’s members'
      : 'the commits this team’s members make';
  const inherit =
    from === 'team'
      ? 'Inherit follows each team’s own choice, then the app setting in Settings → Git & commits.'
      : 'Inherit follows the app setting in Settings → Git & commits. A project’s own choice wins over the team’s.';
  return `How ${whose} are marked: Off leaves them as the agent’s CLI writes them, Co-author adds a Co-authored-by line naming the member, Author makes the member the commit’s author.\n\n${inherit} Off counts as a choice. A change applies to runs started after it.`;
}

/**
 * A project's or a team's own commit marking as a page group: Inherit, Off,
 * Co-author or Author, and what the choice means for its commits.
 */
export function CommitMarkingGroup({
  value,
  onChange,
  appMode,
  inheritsFrom,
}: {
  value: CommitMarkingChoice;
  onChange: (next: CommitMarkingChoice) => void;
  /** The app's commit marking from Settings; null until it is read. */
  appMode: CommitAttributionMode | null;
  inheritsFrom: CommitMarkingInheritsFrom;
}): React.JSX.Element {
  const narrow = useNarrowViewport();
  return (
    <SettingsGroup title="Commit marking">
      <SettingsPanel>
        <SettingsPanelRow
          label="Mark commits made by members"
          layout="choice"
          hint={commitMarkingHint(inheritsFrom)}
          description={
            value === 'inherit'
              ? inheritedLine(appMode, inheritsFrom)
              : COMMIT_MARKING_CONSEQUENCES[value]
          }>
          <SegmentedControl
            ariaLabel="Commit marking"
            options={CHOICES}
            value={value}
            size={narrow ? 'touch' : 'default'}
            onSelect={(next) => {
              if (next !== value) {
                onChange(next);
              }
            }}
          />
        </SettingsPanelRow>
      </SettingsPanel>
    </SettingsGroup>
  );
}
