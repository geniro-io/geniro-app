import { ALLOW_REMOTELY, type IpcRegistry } from '../main/ipc-registry';
import { typedPathSchema } from '../main/ipc-schemas';
import { resolveFolder } from '../main/resolve-folder';
import { IPC, type UpdateState } from '../shared/contracts';

/** Where a server answers otherwise than the app on a Mac does, to its owner and to a paired phone alike. */
export function registerServerChannels(
  registry: IpcRegistry,
  updateState: () => UpdateState,
): void {
  // No window here to open a folder picker in, so the page asks for the path.
  registry.register(IPC.resolveFolder, ALLOW_REMOTELY, (_event, path) =>
    resolveFolder(typedPathSchema.parse(path)),
  );
  registry.register(IPC.getUpdateState, ALLOW_REMOTELY, updateState);
  registry.register(IPC.checkForUpdates, ALLOW_REMOTELY, updateState);
}
