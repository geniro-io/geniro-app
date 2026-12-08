import { SettingsPanelRow } from '../components/settings-panel';
import { Button } from '../components/ui/button';
import { PRACTICE_STEPS } from '../practice/practice-content';
import {
  doneCount,
  hasSampleItems,
  practiceActive,
  practiceSettled,
} from '../practice/practice-steps';
import { useSampleRemoval } from '../practice/removal-dialog';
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
  const finished = active && practiceSettled(practice.practice);
  const samples = hasSampleItems(practice.practice);
  return (
    <SettingsPanelRow
      {...settingRow(GENERAL_SETTINGS.practice)}
      description={
        finished
          ? `Finished · ${doneCount(practice.practice)} of ${PRACTICE_STEPS.length} done`
          : GENERAL_SETTINGS.practice.description
      }
      layout={samples ? 'choice' : 'inline'}
      error={removal.error ?? (practice.busy === null ? practice.error : null)}>
      {active && !finished ? (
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
          {samples || finished ? 'Start again' : 'Start'}
        </Button>
      )}
      {practice.practice.chipRemoved ? (
        <Button
          variant="secondary"
          title="Put the practice chip back in the title bar"
          onClick={() => practice.setChipRemoved(false)}>
          Show the chip
        </Button>
      ) : null}
      {samples ? (
        <Button variant="secondary" onClick={removal.ask}>
          Remove sample items…
        </Button>
      ) : null}
      {removal.dialog}
    </SettingsPanelRow>
  );
}
