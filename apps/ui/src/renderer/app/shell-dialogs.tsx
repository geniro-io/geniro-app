import { WhatsNewDialog } from '../changelog/whats-new-dialog';
import { ShortcutsDialog } from '../components/shortcuts-dialog';
import { DictationHost } from '../dictation/dictation-host';
import { HeldRunsDialog } from '../held-runs/held-runs-dialog';
import { GuideDialog } from '../onboarding/guide-dialog';
import { CoachMark } from '../practice/coach-mark';
import { projectTeamOf } from '../practice/practice-steps';
import type { AppPagesPart } from './use-app-pages';
import type { AppPracticePart } from './use-app-practice';
import type { AppStartPart } from './use-app-start';
import type { ShellActionsPart } from './use-shell-actions';
import type { ShellDataPart } from './use-shell-data';
import type { WayAroundPart } from './use-way-around';
import type { WindowStatePart } from './use-window-state';

/** Dialogs that belong to no page. */
export function ShellDialogs({
  appPages,
  windowState,
  wayAround,
  shellData,
  practiceParts,
  startParts,
  shellActions,
}: {
  appPages: AppPagesPart;
  windowState: WindowStatePart;
  wayAround: WayAroundPart;
  shellData: ShellDataPart;
  practiceParts: AppPracticePart;
  startParts: AppStartPart;
  shellActions: ShellActionsPart;
}): React.JSX.Element {
  const { setSettingsSection, setView } = appPages;
  const { setSettingsSectionOpen, shortcutsOpen, setShortcutsOpen } =
    windowState;
  const { noteJump } = wayAround;
  const { whatsNew, guideOpen, remote, heldRuns } = shellData;
  const { practiceRestart, coachedStep, coachedRunId, practice, setCoachStep } =
    practiceParts;
  const { closeGuide } = startParts;
  const { leaveQuestion } = shellActions;
  return (
    <>
      <WhatsNewDialog
        open={whatsNew.releases.length > 0}
        releases={whatsNew.releases}
        changes={whatsNew.changes}
        current={whatsNew.current ?? ''}
        onClose={whatsNew.dismiss}
        onOpenFullChangelog={() => {
          whatsNew.dismiss();
          noteJump('settings', 'changelog');
          setSettingsSection('changelog');
          setSettingsSectionOpen(true);
          setView('settings');
        }}
      />
      {leaveQuestion}
      <GuideDialog open={guideOpen} onClose={closeGuide} />
      {practiceRestart.dialog}
      {coachedStep !== undefined &&
      (coachedStep.sampleTitle === null || coachedRunId !== null) ? (
        <CoachMark
          step={coachedStep.id}
          context={{
            runId: coachedRunId,
            title: coachedStep.sampleTitle,
            projectName: practice.sampleProject?.name ?? null,
            runsAsTeam:
              practice.sampleProject !== null &&
              projectTeamOf(practice.sampleProject) !== null,
            teamName: practice.sampleTeamName,
          }}
          onStop={() => setCoachStep(null)}
        />
      ) : null}
      {remote ? null : (
        <DictationHost
          onOpenVoiceSettings={() => {
            noteJump('settings', 'voice');
            setSettingsSection('voice');
            setSettingsSectionOpen(true);
            setView('settings');
          }}
        />
      )}
      <ShortcutsDialog
        open={shortcutsOpen}
        onClose={() => setShortcutsOpen(false)}
      />
      <HeldRunsDialog
        open={heldRuns.open}
        runs={heldRuns.runs}
        answering={heldRuns.answering}
        error={heldRuns.error}
        onAnswer={heldRuns.answer}
        onDismiss={heldRuns.dismiss}
      />
    </>
  );
}
