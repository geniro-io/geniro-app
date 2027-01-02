import { NotebookPen } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

import { NO_CHROME } from '../../command-center/inbox-store';
import { createLiveValue, useLiveValue } from '../../components/live-value';
import { useLatestCallback } from '../../components/use-latest-callback';
import { useReadNow } from '../../components/use-read-now';
import type { AgentsPanelPopup } from '../agents-panel';
import { GOAL_CHECK_CARD } from '../geniro-tool';
import { goalCheckCardOf } from '../goal-cards';
import type { StandingCheckCard } from '../goal-check';
import {
  AGENTS_PANEL_COLLAPSED_FLAG,
  INSPECTOR_VIEWS,
  type InspectorView,
  inspectorViewFlag,
  revealInspectorView,
  setInspectorItem,
  setInspectorOpen,
} from '../panel-flags';
import { pluginOpenFlag } from '../plugin-blocks';
import type { InspectorPlacement } from '../thread-inspector';
import { subscribeHeldNotes, unsavedNotesOf } from '../thread-notes-held';
import { readThreadFlag, writeThreadFlag } from '../thread-ui-memory';
import { payloadString } from '../transcript-item';
import type { ChatsScreen } from './chats-screen';
import type { ApprovalAnswersPart } from './use-approval-answers';
import type { ChatsShellPart } from './use-chats-shell';
import type { OpenRunPart } from './use-open-run';
import type { RequestCardsPart } from './use-request-cards';
import type { RunActionsPart } from './use-run-actions';

const NO_CHROME_VALUE = createLiveValue(NO_CHROME);

/** The details panel: which view it shows, and opening it from elsewhere. */
export function useInspectorPanel({
  screen,
  shell,
  openRun,
  runActions,
  approvalAnswers,
  requestCards,
}: {
  screen: ChatsScreen;
  shell: ChatsShellPart;
  openRun: OpenRunPart;
  runActions: RunActionsPart;
  approvalAnswers: ApprovalAnswersPart;
  requestCards: RequestCardsPart;
}) {
  const { hosted, onProcessesOpened, processesRequest, active, split } = screen;
  const {
    phoneViewport,
    isHosted,
    narrowViewport,
    listHiddenByUser,
    listPinned,
    tabletViewport,
    listAutoHidden,
    setListPinned,
    setListAutoHidden,
    setListHiddenByUser,
    pane,
  } = shell;
  const { activeRunId, managerShown, activeRunIdRef, handleActivateRun } =
    openRun;
  const { notice } = runActions;
  const { respondApproval } = approvalAnswers;
  const { requestRows, openRequestId } = requestCards;

  const inspectorView: InspectorView = useReadNow(() =>
    activeRunId === null
      ? 'list'
      : (INSPECTOR_VIEWS.find(
          (view) =>
            readThreadFlag(activeRunId, inspectorViewFlag(view)) === true,
        ) ?? 'list'),
  );
  /** What the agents' and the plugins' views can be open on, as read last. */
  const inspectorItemsRef = useRef<
    Record<'agents' | 'plugins', readonly string[]>
  >({ agents: [], plugins: [] });
  const inspectorPlacement: InspectorPlacement = phoneViewport
    ? 'page'
    : 'column';
  const inspectorShut = useReadNow(() =>
    activeRunId === null
      ? null
      : readThreadFlag(activeRunId, AGENTS_PANEL_COLLAPSED_FLAG),
  );
  const hostedChrome = useLiveValue(hosted?.chrome ?? NO_CHROME_VALUE);
  const managerHalf = hostedChrome.half;
  const noteManagerRun = managerHalf?.onRun;
  useEffect(() => {
    if (activeRunId !== null) {
      noteManagerRun?.(activeRunId);
    }
  }, [activeRunId, noteManagerRun]);
  const inspectorOpen =
    activeRunId !== null &&
    hosted?.hideHeader !== true &&
    (managerHalf?.detailsShown ?? pane.ownsDetails) &&
    inspectorShut === false;
  const showAgentsPanel = inspectorOpen && inspectorPlacement === 'column';
  const listCollapsed =
    split !== null && pane.pair
      ? !split.room.listShown
      : !isHosted &&
        !narrowViewport &&
        (listHiddenByUser ||
          ((activeRunId !== null || managerShown || pane.parked) &&
            !listPinned &&
            (tabletViewport || listAutoHidden)));
  const showList = useLatestCallback((): void => {
    setListPinned(true);
    setListAutoHidden(false);
    setListHiddenByUser(false);
  }, [setListHiddenByUser]);
  const hideList = useLatestCallback((): void => {
    split?.list.setRenaming(false);
    setListPinned(false);
    setListHiddenByUser(true);
  }, [setListHiddenByUser]);
  const collapseList = useLatestCallback((): void => {
    setListPinned(false);
    setListAutoHidden(true);
  }, []);
  const restoreList = useLatestCallback(
    (): void => setListAutoHidden(false),
    [],
  );
  const openInspector = useLatestCallback(
    (view: InspectorView, item?: string): void => {
      if (activeRunId === null) {
        return;
      }
      if (view === 'agents' || view === 'plugins') {
        setInspectorItem(
          activeRunId,
          view,
          inspectorItemsRef.current[view],
          item ?? null,
        );
      }
      if (view === 'plugins' && item !== undefined) {
        writeThreadFlag(activeRunId, pluginOpenFlag(item), true);
      }
      revealInspectorView(activeRunId, view);
    },
    [activeRunId],
  );
  const toggleInspector = useLatestCallback(
    (open: boolean): void => {
      if (activeRunId === null) {
        return;
      }
      setInspectorOpen(activeRunId, open);
    },
    [activeRunId],
  );
  const shutInspector = useLatestCallback(
    (): void => toggleInspector(false),
    [toggleInspector],
  );
  /**
   * The run popup open now — "Where the run went" or "Processes" — and the run
   * it is about. Drawn beside the inspector, so opening one never opens the
   * panel. A popup is for looking at now: a change of thread closes it.
   */
  const [runPopup, setRunPopup] = useState<{
    popup: AgentsPanelPopup;
    runId: string;
  } | null>(null);
  const runPopupShown: AgentsPanelPopup | null =
    runPopup !== null && runPopup.runId === activeRunId ? runPopup.popup : null;
  const openRunPopup = useLatestCallback(
    (popup: AgentsPanelPopup): void => {
      if (activeRunId !== null) {
        setRunPopup({ popup, runId: activeRunId });
      }
    },
    [activeRunId],
  );
  const closeRunPopup = useLatestCallback((): void => setRunPopup(null), []);
  useEffect(() => {
    setRunPopup(null);
  }, [activeRunId]);
  const openRequestedProcesses = useLatestCallback(
    (runId: string): void => {
      setRunPopup({ popup: 'processes', runId });
      onProcessesOpened?.();
    },
    [onProcessesOpened],
  );
  useEffect(() => {
    if (processesRequest !== null && processesRequest === activeRunId) {
      openRequestedProcesses(processesRequest);
    }
  }, [processesRequest, activeRunId, openRequestedProcesses]);
  /** The team note pressed last, a new object for every press, so the Notes page goes to it open or not. */
  const [notePressed, setNotePressed] = useState<{ seq: number } | null>(null);
  const openNotes = useLatestCallback(
    (selected: number | null): void => {
      setNotePressed(selected === null ? null : { seq: selected });
      openInspector('notes');
    },
    [openInspector],
  );
  /** The thread the unsaved-notes notice names, until its text is stored or given up. */
  const notesUnsavedRunIdRef = useRef<string | null>(null);
  const sayNotesUnsaved = useLatestCallback(
    (runId: string): void => {
      const said = notesUnsavedRunIdRef.current;
      // A save left behind failed late: the open thread's own notice stays.
      if (
        said !== null &&
        said !== runId &&
        said === activeRunIdRef.current &&
        unsavedNotesOf(said) !== null
      ) {
        return;
      }
      notesUnsavedRunIdRef.current = runId;
      notice.show({
        id: `notes-unsaved:${runId}`,
        icon: <NotebookPen />,
        title: 'Your notes are not saved',
        detail: 'Your text is kept on this device.',
        action: {
          label: 'Open notes',
          onAction: () => {
            revealInspectorView(runId, 'notes');
            if (activeRunIdRef.current !== runId) {
              handleActivateRun(runId);
            }
          },
        },
      });
    },
    [notice, handleActivateRun],
  );
  useEffect(
    () =>
      subscribeHeldNotes(() => {
        const runId = notesUnsavedRunIdRef.current;
        if (runId !== null && unsavedNotesOf(runId) === null) {
          notesUnsavedRunIdRef.current = null;
          notice.dismiss(`notes-unsaved:${runId}`);
        }
      }),
    [notice],
  );
  // A reload cuts a save off before anyone could say so.
  useEffect(() => {
    if (
      active &&
      !isHosted &&
      activeRunId !== null &&
      !(inspectorOpen && inspectorView === 'notes') &&
      unsavedNotesOf(activeRunId) !== null
    ) {
      sayNotesUnsaved(activeRunId);
    }
  }, [active, isHosted, activeRunId]);
  const openTeamNote = useLatestCallback(
    (seq: number | null): void => openNotes(seq),
    [openNotes],
  );
  const openProgressTimeline = useLatestCallback(
    (): void => openInspector('history'),
    [openInspector],
  );
  const [dockReveal, setDockReveal] = useState<string | null>(null);
  const revealGoalCard = useLatestCallback(
    (itemId: string): void => {
      if (inspectorPlacement !== 'column') {
        toggleInspector(false);
      }
      setDockReveal(itemId);
    },
    [inspectorPlacement, toggleInspector],
  );
  const dockRevealed = useLatestCallback(() => setDockReveal(null), []);
  /** The open permission cards for goal checks, by request id, as the goal list presses them. */
  const goalCheckCards = (): ReadonlyMap<string, StandingCheckCard> => {
    const cards = new Map<string, StandingCheckCard>();
    for (const item of requestRows) {
      if (payloadString(item.payload, 'toolName') !== GOAL_CHECK_CARD) {
        continue;
      }
      const requestId = openRequestId(item);
      const card = goalCheckCardOf(
        (item.payload as { input?: unknown } | null)?.input,
      );
      if (requestId === null || card === null) {
        continue;
      }
      cards.set(requestId, {
        commands: card.commands,
        respond: (allow) => respondApproval(item, allow),
        reveal: () => revealGoalCard(item.id),
      });
    }
    return cards;
  };

  return {
    hostedChrome,
    setNotePressed,
    inspectorOpen,
    inspectorView,
    inspectorPlacement,
    toggleInspector,
    openInspector,
    runPopupShown,
    showList,
    listCollapsed,
    hideList,
    inspectorItemsRef,
    openNotes,
    openProgressTimeline,
    openRunPopup,
    openTeamNote,
    dockReveal,
    dockRevealed,
    shutInspector,
    goalCheckCards,
    sayNotesUnsaved,
    notePressed,
    closeRunPopup,
    showAgentsPanel,
    collapseList,
    restoreList,
  };
}

export type InspectorPanelPart = ReturnType<typeof useInspectorPanel>;
