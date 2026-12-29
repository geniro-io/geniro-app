import { ALLOW_REMOTELY, type IpcRegistry } from '../main/ipc-registry';
import { typedPathSchema } from '../main/ipc-schemas';
import { resolveFolder } from '../main/resolve-folder';
import {
  IPC,
  type PullRequestMergeReading,
  type PullRequestMergeResult,
  type UpdateState,
} from '../shared/contracts';

export const NO_CARDS_YET =
  'Geniro on a server does not run cards yet. Start this work in a chat.';
export const NO_MERGE_YET =
  'Geniro on a server does not merge pull requests yet. Merge it on its own page.';

/** Where a server answers otherwise than the app on a Mac does, to its owner and to a paired phone alike. */
export function registerServerChannels(
  registry: IpcRegistry,
  updateState: () => UpdateState,
): void {
  for (const channel of [
    IPC.startTaskRun,
    IPC.startEpicRun,
    IPC.getTaskStartPlace,
  ]) {
    registry.register(channel, ALLOW_REMOTELY, () => ({
      ok: false,
      error: NO_CARDS_YET,
    }));
  }
  registry.register(
    IPC.readPullRequestMerge,
    ALLOW_REMOTELY,
    (): PullRequestMergeReading => ({ unavailable: NO_MERGE_YET }),
  );
  registry.register(
    IPC.mergePullRequest,
    ALLOW_REMOTELY,
    (): PullRequestMergeResult => ({
      status: 'refused',
      reason: 'blocked',
      text: NO_MERGE_YET,
    }),
  );
  // No window here to open a folder picker in, so the page asks for the path.
  registry.register(IPC.resolveFolder, ALLOW_REMOTELY, (_event, path) =>
    resolveFolder(typedPathSchema.parse(path)),
  );
  registry.register(IPC.getUpdateState, ALLOW_REMOTELY, updateState);
  registry.register(IPC.checkForUpdates, ALLOW_REMOTELY, updateState);
}
