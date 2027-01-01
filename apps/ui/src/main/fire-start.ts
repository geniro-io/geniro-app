import type { DaemonHandle } from '../shared/contracts';
import { daemonPost, DaemonRefusal, messageOf } from './daemon-call';
import {
  isRefusedForGood,
  refusalLineOf,
  reportFailure,
  runSnapshotOf,
  type RunStartDeps,
  workPlaceOf,
  type Worktree,
} from './task-run-start';

/** A fire's worktree, and the folder it was cut from. */
export interface FireWorktree extends Worktree {
  folder: string;
}

export interface FireStartDeps extends Pick<
  RunStartDeps,
  | 'gitStamp'
  | 'agentOptions'
  | 'customInstructions'
  | 'replyLanguage'
  | 'fetchTimeoutMs'
> {
  log: (message: string) => void;
  prepareFireWorktree: (input: {
    fireId: string;
    scheduleId: string;
    folder: string;
    branch: string;
    projectId: string;
  }) => Promise<FireWorktree>;
  discardFireWorktree: (fireId: string) => Promise<unknown>;
}

/** One chat the daemon handed out to be started in a worktree of its own. */
export interface FireStart {
  fireId: string;
  /** The schedule or the trigger it belongs to. */
  ownerId: string;
  /** Whose GitHub account git uses while the worktree is cut. */
  projectId: string;
  folder: string;
  branch: string;
  /** What the log calls it: `schedule "Nightly"`. */
  label: string;
  /** Its route: a start is posted to `<route>/runs`, a failure to `<route>/failed`. */
  route: string;
  /** The refusal that means another pass took it. */
  takenCode: string;
  /** What its start says beside the branch and the run settings. */
  body?: (cutFrom: Pick<FireWorktree, 'folder'>) => Record<string, unknown>;
  /** Its agent works on another machine, so no worktree is cut here. */
  elsewhere?: boolean;
}

/**
 * Cut the worktree and post the start. A worktree that cannot be made and a
 * refusal that waiting does not change are reported; anything else is left for
 * the next tick, which finds the worktree standing.
 */
export async function startFire(
  deps: FireStartDeps,
  handle: DaemonHandle,
  fire: FireStart,
): Promise<void> {
  let worktree: FireWorktree | null;
  try {
    worktree =
      fire.elsewhere === true
        ? null
        : await deps.prepareFireWorktree({
            fireId: fire.fireId,
            scheduleId: fire.ownerId,
            folder: fire.folder,
            branch: fire.branch,
            projectId: fire.projectId,
          });
  } catch (error) {
    const line = messageOf(error).trim() || 'git failed without saying why';
    deps.log(`${fire.label} could not prepare a worktree: ${line}`);
    await reportFailed(deps, handle, fire, line);
    return;
  }

  try {
    await daemonPost(
      handle,
      `${fire.route}/runs`,
      {
        branch: worktree?.branch ?? null,
        ...fire.body?.(worktree ?? fire),
        ...(await runSnapshotOf(deps, worktree?.path ?? fire.folder)),
      },
      deps.fetchTimeoutMs,
    );
    deps.log(
      `${fire.label} began ${worktree === null ? 'on another machine' : workPlaceOf(worktree)}`,
    );
  } catch (error) {
    if (error instanceof DaemonRefusal && error.code === fire.takenCode) {
      return;
    }
    deps.log(`${fire.label} did not begin: ${messageOf(error)}`);
    if (!isRefusedForGood(error)) {
      return;
    }
    await reportFailed(deps, handle, fire, refusalLineOf(error));
    if (worktree === null) {
      return;
    }
    await deps
      .discardFireWorktree(fire.fireId)
      .catch((cleanupError: unknown) => {
        deps.log(
          `${fire.label} could not release its worktree: ${messageOf(cleanupError)}`,
        );
      });
  }
}

async function reportFailed(
  deps: FireStartDeps,
  handle: DaemonHandle,
  fire: FireStart,
  line: string,
): Promise<void> {
  try {
    await reportFailure(deps, handle, `${fire.route}/failed`, line);
  } catch (error) {
    deps.log(`${fire.label} could not report its failure: ${messageOf(error)}`);
  }
}
