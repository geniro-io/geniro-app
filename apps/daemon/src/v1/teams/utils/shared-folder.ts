import { checkoutHeadOf } from '../../agents/utils/repository-root';
import { callFolderPath } from './call-folder';

/** A call already at work in a run, and the run's subfolder it works in. */
export interface CallInFolder {
  callId: string;
  name: string;
  folder: string | null;
}

/**
 * What a call is told when `others` already work in the same checkout as
 * `folder`, or null when none does. A warning, never a refusal.
 */
export function sharedFolderNote(
  root: string,
  folder: string | null,
  others: readonly CallInFolder[],
): string | null {
  if (others.length === 0) {
    return null;
  }
  const mine = checkoutHeadOf(callFolderPath(root, folder));
  const sharing = others
    .filter(
      (other) =>
        checkoutHeadOf(callFolderPath(root, other.folder)).root === mine.root,
    )
    .map((other) => `${other.name} (${other.callId})`);
  if (sharing.length === 0) {
    return null;
  }
  const who =
    sharing.length === 1
      ? `${sharing[0]} is`
      : `${sharing.slice(0, -1).join(', ')} and ${sharing.at(-1)} are`;
  const branch = !mine.repository
    ? ''
    : mine.branch === null
      ? ', on a detached HEAD'
      : `, on branch ${JSON.stringify(mine.branch)}`;
  return `[geniro] Shared folder: ${who} already running in the folder this call works in${branch}. Make your own worktree before switching branches.`;
}
