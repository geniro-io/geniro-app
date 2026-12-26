import { useState } from 'react';

import type {
  PullRequestInfo,
  PullRequestMergeRequest,
  PullRequestMergeResult,
  PullRequestRef,
} from '../../shared/contracts';
import { useLatestCallback } from '../components/use-latest-callback';
import { MergePullRequestDialog } from './merge-pull-request-dialog';
import {
  announcePullRequestMerged,
  notePullRequestMerge,
  type PullRequestMerge,
  usePullRequestMerges,
} from './pull-request-merges';

export interface PullRequestMerging {
  /** What the user's last press of Merge came to, by pull request URL. */
  byUrl: ReadonlyMap<string, PullRequestMerge>;
  /** Opens the merge dialog; nothing is merged before its own press. */
  open: (ref: PullRequestRef, info: PullRequestInfo) => void;
}

/** Carries out a press that may outlive the screen it was made on. */
async function mergeOnHost(
  request: PullRequestMergeRequest,
): Promise<PullRequestMergeResult> {
  const { url } = request.ref;
  notePullRequestMerge(url, { phase: 'merging' });
  let result: PullRequestMergeResult;
  try {
    result = await window.geniro.mergePullRequest(request);
  } catch {
    notePullRequestMerge(url, { phase: 'unanswered' });
    return { status: 'unknown' };
  }
  if (result.status === 'merged') {
    announcePullRequestMerged(url);
  } else {
    notePullRequestMerge(
      url,
      result.status === 'refused'
        ? { phase: 'refused', text: result.text }
        : { phase: 'unconfirmed' },
    );
  }
  return result;
}

/**
 * One thread's Merge: the buttons of its lists, and the dialog they open. The
 * dialog is drawn by the screen, not by the list, which may close under it.
 */
export function usePullRequestMerge({
  runId,
  working,
  refresh,
}: {
  runId: string | null;
  /** The thread's agent is in a turn. */
  working: boolean;
  /** Reads the thread's pull requests again: a refusal or the dialog's own reading differs from the row. */
  refresh: () => void;
}): { merging: PullRequestMerging; dialog: React.JSX.Element | null } {
  const byUrl = usePullRequestMerges();
  const [target, setTarget] = useState<{
    runId: string;
    ref: PullRequestRef;
    info: PullRequestInfo;
  } | null>(null);
  const open = useLatestCallback(
    (ref: PullRequestRef, info: PullRequestInfo): void => {
      if (runId !== null) {
        setTarget({ runId, ref, info });
      }
    },
    [runId],
  );
  return {
    merging: { byUrl, open },
    dialog:
      target === null ? null : (
        <MergePullRequestDialog
          key={target.ref.url}
          pullRequest={target.ref}
          info={target.info}
          working={working && target.runId === runId}
          merge={async (request) => {
            const result = await mergeOnHost({
              ...request,
              ref: target.ref,
              runId: target.runId,
            });
            if (result.status === 'refused') {
              refresh();
            }
            return result;
          }}
          onHeld={refresh}
          onClose={() => setTarget(null)}
        />
      ),
  };
}
