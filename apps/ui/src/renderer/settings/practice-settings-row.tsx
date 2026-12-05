import { SettingsPanelRow } from '../components/settings-panel';
import { Button } from '../components/ui/button';
import { useSampleRemoval } from '../practice/practice-panel';
import { hasSampleItems, practiceActive } from '../practice/practice-steps';
import type { PracticeController } from '../practice/use-practice';
import { GENERAL_SETTINGS } from './catalog/general';
import { settingRow } from './settings-catalog';

/** Settings → General's way into the practice, and out of its sample items. */
export function PracticeSettingsRow({
  practice,
  onStart,
  onContinue,
}: {
  practice: PracticeController;
  onStart: () => void;
  onContinue: () => void;
}): React.JSX.Element {
  const removal = useSampleRemoval(practice);
  const active = practiceActive(practice.practice);
  const samples = hasSampleItems(practice.practice);
  return (
    <SettingsPanelRow
      {...settingRow(GENERAL_SETTINGS.practice)}
      description={GENERAL_SETTINGS.practice.description}
      layout="choice"
      error={practice.busy === null ? practice.error : null}>
      {active ? (
        <Button
          variant="secondary"
          title="Show the practice and go to Chats"
          onClick={onContinue}>
          Continue
        </Button>
      ) : (
        <Button
          variant="secondary"
          busy={practice.busy === 'starting'}
          title="Make the sample threads and open the practice beside Chats"
          onClick={onStart}>
          {samples ? 'Start again' : 'Start'}
        </Button>
      )}
      {samples ? (
        <Button
          variant="secondary"
          title="See what the practice made, then remove it"
          onClick={removal.ask}>
          Remove sample items
        </Button>
      ) : null}
      {removal.dialog}
    </SettingsPanelRow>
  );
}
