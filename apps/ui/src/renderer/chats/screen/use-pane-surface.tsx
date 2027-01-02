import { useLayoutEffect, useMemo, useRef } from 'react';

import { useWrittenRef } from '../../components/use-written-ref';
import type { PaneSurface } from '../chats-split';
import { readRunById } from '../read-run';
import type { ChatsScreen } from './chats-screen';
import type { CallRevealPart } from './use-call-reveal';
import type { ChatCommandsPart } from './use-chat-commands';
import type { ChatsShellPart } from './use-chats-shell';
import type { NewChatSetupsPart } from './use-new-chat-setups';
import type { OpenRunPart } from './use-open-run';
import type { RunActionsPart } from './use-run-actions';
import type { ThreadLifecyclePart } from './use-thread-lifecycle';
import type { ThreadSearchPart } from './use-thread-search';

/** What this pane does when the page, or the other pane, sends it a press. */
export function usePaneSurface({
  screen,
  shell,
  openRun,
  runActions,
  threadSearch,
  lifecycle,
  newChatSetups,
  callReveal,
  commands,
}: {
  screen: ChatsScreen;
  shell: ChatsShellPart;
  openRun: OpenRunPart;
  runActions: RunActionsPart;
  threadSearch: ThreadSearchPart;
  lifecycle: ThreadLifecyclePart;
  newChatSetups: NewChatSetupsPart;
  callReveal: CallRevealPart;
  commands: ChatCommandsPart;
}): void {
  const { split: pane } = screen;
  const { chatApi, teamApi } = shell;
  const latest: PaneSurface = {
    openRun: openRun.openHere,
    newChat: lifecycle.newChatHere,
    park: openRun.deactivateRun,
    showHit: threadSearch.showHit,
    askAgent: callReveal.askAgent,
    savedSetups: () => newChatSetups.savedConfigurationActions,
    continueSession: commands.continueSession,
    startWith: lifecycle.startWith,
    renameRun: commands.renameRun,
    archiveRun: lifecycle.handleArchiveRun,
    deleteRun: runActions.handleDeleteRun,
    restoreRun: lifecycle.restoreRun,
    sendCallMessage: openRun.sendCallMessage,
    isGone: (runId) =>
      readRunById(chatApi, teamApi, runId, { includeSystem: true }).then(
        (run) => run === undefined,
        () => false,
      ),
    rowOf: openRun.runRowOf,
    setError: openRun.setError,
  };
  const latestRef = useRef(latest);
  useWrittenRef(latestRef, latest);
  const surface = useMemo(
    (): PaneSurface => ({
      openRun: (runId) => latestRef.current.openRun(runId),
      newChat: () => latestRef.current.newChat(),
      park: () => latestRef.current.park(),
      showHit: (hit) => latestRef.current.showHit(hit),
      askAgent: (runId, row) => latestRef.current.askAgent(runId, row),
      savedSetups: () => latestRef.current.savedSetups(),
      continueSession: () => latestRef.current.continueSession(),
      startWith: (target, at) => latestRef.current.startWith(target, at),
      renameRun: (runId) => latestRef.current.renameRun(runId),
      archiveRun: (runId) => latestRef.current.archiveRun(runId),
      deleteRun: (runId) => latestRef.current.deleteRun(runId),
      restoreRun: (runId) => latestRef.current.restoreRun(runId),
      sendCallMessage: (...message) =>
        latestRef.current.sendCallMessage(...message),
      isGone: (runId) => latestRef.current.isGone(runId),
      rowOf: (runId) => latestRef.current.rowOf(runId),
      setError: (error) => latestRef.current.setError(error),
    }),
    [],
  );
  const split = pane?.split ?? null;
  const id = pane?.id ?? null;
  useLayoutEffect(
    () =>
      split === null || id === null ? undefined : split.register(id, surface),
    [split, id, surface],
  );
  // A pane off the page has nowhere to say what the list's own action ran into.
  const { error, setError } = openRun;
  const { parked } = shell.pane;
  useLayoutEffect(() => {
    if (parked && error !== null && split !== null && id === 'main') {
      const beside = split.get().runs.side;
      if (beside !== null) {
        split.surfaceOf(beside)?.setError(error);
        setError(null);
      }
    }
  }, [parked, error, split, id, setError]);
}
