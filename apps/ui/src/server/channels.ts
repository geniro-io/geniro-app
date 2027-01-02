import {
  ALLOW_REMOTELY,
  denyGuests,
  type IpcRegistry,
} from '../main/ipc-registry';
import { gitIdentitySchema, typedPathSchema } from '../main/ipc-schemas';
import { resolveFolder } from '../main/resolve-folder';
import { IPC, type UpdateState } from '../shared/contracts';
import { GIT_IDENTITY_CHANNEL } from '../shared/machines';
import { adoptGitIdentity } from './git-identity';

/** Where a server answers otherwise than the app on a Mac does, to its owner and to a paired phone alike. */
export function registerServerChannels(
  registry: IpcRegistry,
  updateState: () => UpdateState,
  gitIdentitySet: () => void,
): void {
  // No window here to open a folder picker in, so the page asks for the path.
  registry.register(IPC.resolveFolder, ALLOW_REMOTELY, (_event, path) =>
    resolveFolder(typedPathSchema.parse(path)),
  );
  registry.register(
    GIT_IDENTITY_CHANNEL,
    denyGuests('names who signs the commits made on this server'),
    async (_event, identity) => {
      const signs = await adoptGitIdentity(
        gitIdentitySchema.nullable().parse(identity),
      );
      gitIdentitySet();
      return signs;
    },
  );
  registry.register(IPC.getUpdateState, ALLOW_REMOTELY, updateState);
  registry.register(IPC.checkForUpdates, ALLOW_REMOTELY, updateState);
}
