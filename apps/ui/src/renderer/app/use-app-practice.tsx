import { useEffect, useRef, useState } from 'react';

import type { PracticeStepId } from '../../shared/contracts';
import { useLatestCallback } from '../components/use-latest-callback';
import { PRACTICE_STEPS } from '../practice/practice-content';
import {
  hasSampleItems,
  needsSampleProject,
  practiceActive,
  practicePanelShown,
  practiceStepView,
} from '../practice/practice-steps';
import { useSampleRemoval } from '../practice/removal-dialog';
import { usePractice } from '../practice/use-practice';
import type { AppPagesPart } from './use-app-pages';
import type { ShellDataPart } from './use-shell-data';

/** The practice and the offers made at a start. */
export function useAppPractice({
  appPages,
  shellData,
}: {
  appPages: AppPagesPart;
  shellData: ShellDataPart;
}) {
  const { setManagerOpen, setView, setManagerMessage, phase } = appPages;
  const { remote, apis, clientRef, capabilities } = shellData;

  const practice = usePractice(
    remote ? null : apis,
    remote ? null : clientRef.current,
    capabilities.capabilities?.agents[0]?.agent ?? null,
  );
  const [coachStep, setCoachStep] = useState<PracticeStepId | null>(null);
  const [chatListRefresh, setChatListRefresh] = useState(0);
  const practiceShown = practicePanelShown(practice.practice, remote);
  /** A step of the sample project is shown on the way to making one while there is none. */
  const coachedId = (step: PracticeStepId): PracticeStepId =>
    practice.sampleProjectMissing && needsSampleProject(step)
      ? 'project'
      : step;
  const coachedStep =
    coachStep === null
      ? undefined
      : PRACTICE_STEPS.find((step) => step.id === coachedId(coachStep));
  const coachedRunId =
    coachedStep === undefined || coachedStep.sampleTitle === null
      ? null
      : (practice.practice.sample.runIds[PRACTICE_STEPS.indexOf(coachedStep)] ??
        practice.practice.sample.runIds[0] ??
        null);

  useEffect(() => {
    if (
      coachStep !== null &&
      (practice.practice.steps[coachStep] === 'done' ||
        !practiceActive(practice.practice))
    ) {
      setCoachStep(null);
    }
  }, [coachStep, practice.practice]);

  const openManager = useLatestCallback((): void => {
    setManagerOpen(true);
    setView('chats');
  }, []);
  const managerMessageTaken = useLatestCallback(
    (): void => setManagerMessage(null),
    [],
  );
  const showPracticeStep = useLatestCallback((step: PracticeStepId): void => {
    setView(practiceStepView(coachedId(step)));
    setCoachStep(step);
  }, []);

  const beginPractice = useLatestCallback(
    async (answeringOffer = false): Promise<boolean> => {
      if (!(await practice.start({ answeringOffer }))) {
        return false;
      }
      setChatListRefresh((count) => count + 1);
      setView('chats');
      return true;
    },
    [practice],
  );
  const practiceRestart = useSampleRemoval(
    practice,
    () => void beginPractice(),
  );

  /** Starts the practice, first offering to remove what an earlier one left. */
  const startPractice = useLatestCallback(
    async (answeringOffer = false): Promise<boolean> => {
      if (hasSampleItems(practice.practice)) {
        practiceRestart.ask();
        return true;
      }
      return beginPractice(answeringOffer);
    },
    [practice, practiceRestart, beginPractice],
  );

  const continuePractice = useLatestCallback((): void => {
    practice.setHidden(false);
    setView('chats');
  }, [practice]);

  /** Help, the offer card and onboarding's Learn by doing: continue a running practice, else start one. */
  const openPractice = useLatestCallback(
    async (answeringOffer = false): Promise<boolean> => {
      if (practiceActive(practice.practice)) {
        continuePractice();
        return true;
      }
      return startPractice(answeringOffer);
    },
    [practice, continuePractice, startPractice],
  );

  const [practiceQueued, setPracticeQueued] = useState(false);
  const [offerOpen, setOfferOpen] = useState(false);
  const offerCheckedRef = useRef(false);
  const [offerSettled, setOfferSettled] = useState(false);
  const [migrationOpen, setMigrationOpen] = useState(false);
  const migrationCheckedRef = useRef(false);
  const [migrationSettled, setMigrationSettled] = useState(false);

  useEffect(() => {
    if (
      !practiceQueued ||
      phase !== 'ready' ||
      apis === null ||
      practice.busy !== null
    ) {
      return;
    }
    setPracticeQueued(false);
    void openPractice().then((opened) => {
      if (!opened) {
        setOfferOpen(true);
      }
    });
  }, [practiceQueued, phase, apis, practice.busy, openPractice]);

  const answerOffer = useLatestCallback(
    async (start: boolean): Promise<void> => {
      if (start && !(await openPractice(true))) {
        return;
      }
      setOfferOpen(false);
      practice.markOfferShown();
    },
    [openPractice, practice],
  );

  /**
   * The menu bar's Clear Agent Cache: forget, then RELOAD.
   *
   * The reload is the whole of the renderer's half. `useAgentVocabulary`
   * caches per hook INSTANCE — the composer holds three, the graph inspector
   * three more — so the daemon forgetting is only half a press, and a reload
   * drops every one of them along with the rest of this window's state. It
   * also replaced the confirmation line this first shipped with, on the
   * report: "нам не нужно вот это добавлять… просто должен перезагружать".
   * A reload is its own confirmation, and it costs the composer's unsent text,
   * which is the trade the row is understood to make.
   *
   * ONLY after the daemon has answered, and never on a failure: reloading
   * first would refill the caches from the daemon that has not cleared them
   * yet, and reloading after one would hide the failure behind a window that
   * looks like it worked. A failure goes to the daemon's log instead, which is
   * where every other renderer failure goes.
   */
  const clearAgentCaches = useLatestCallback((): void => {
    if (!apis) {
      // No daemon, so no cache to clear — and the connection banner is already
      // on screen saying so.
      return;
    }
    void apis.agents
      .clearAgentCaches()
      .then(() => window.location.reload())
      .catch((err: unknown) => {
        void apis.diagnostics
          .recordUiLog({
            uiLogDto: {
              level: 'error',
              message: `clearing the agent cache failed: ${err instanceof Error ? err.message : String(err)}`,
              context: { kind: 'clear-agent-cache' },
            },
          })
          .catch(() => undefined);
      });
  }, [apis]);

  return {
    clearAgentCaches,
    setPracticeQueued,
    migrationCheckedRef,
    setMigrationOpen,
    setMigrationSettled,
    offerCheckedRef,
    migrationSettled,
    migrationOpen,
    setOfferOpen,
    setOfferSettled,
    openManager,
    practice,
    offerOpen,
    answerOffer,
    chatListRefresh,
    managerMessageTaken,
    startPractice,
    continuePractice,
    practiceRestart,
    coachedStep,
    coachedRunId,
    setCoachStep,
    offerSettled,
    practiceShown,
    showPracticeStep,
  };
}

export type AppPracticePart = ReturnType<typeof useAppPractice>;
