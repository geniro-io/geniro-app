import type {
  AccessKeyRight,
  AccessKeysState,
  CreatedAccessKey,
} from '../../shared/access-keys';
import type { DaemonHandle, Settings } from '../../shared/contracts';
import { runSettingsOf } from '../../shared/contracts';
import { readGitStamp } from '../git-info';
import { readRepositoryBase } from '../repository-source';
import { runSnapshotOf, type RunStartDeps } from '../task-run-start';
import type { AccessKeys } from './access-keys';
import { ApiGate } from './api-gate';

/** Where programs come in: the Mac's own loopback port, or the gateway a server already listens on. */
export interface ApiDoor {
  url: () => string | null;
  problem: () => string | null;
  /** Opens or closes with the first key and the last one. */
  sync: () => Promise<void>;
}

/** The access keys as the settings, `geniro keys` and the door see them, over one list. */
export class AccessKeysService {
  constructor(
    private readonly keys: AccessKeys,
    private readonly gate: ApiGate,
    private readonly door: ApiDoor,
    private readonly commandFolder: string | null = null,
  ) {}

  state(): AccessKeysState {
    return {
      keys: this.keys.list(),
      url: this.door.url(),
      problem: this.door.problem(),
      commandFolder: this.commandFolder,
    };
  }

  async create(name: string, right: AccessKeyRight): Promise<CreatedAccessKey> {
    const { secret } = this.keys.create(name, right);
    await this.door.sync();
    return { secret, state: this.state() };
  }

  /** The key opens nothing from this moment, and what it holds open ends. */
  async revoke(id: string): Promise<AccessKeysState> {
    this.keys.revoke(id);
    this.gate.close(id);
    await this.door.sync();
    return this.state();
  }
}

/** The gate over this process's own daemon, settings and git, the same in the app and on a server. */
export function apiGateOf(
  keys: AccessKeys,
  supervisor: {
    getHandle: () => DaemonHandle | null;
    start: () => Promise<DaemonHandle>;
  },
  settings: () => Settings,
): ApiGate {
  const deps: Parameters<typeof runSnapshotOf>[0] = {
    customInstructions: () => settings().customInstructions,
    replyLanguage: () => settings().replyLanguage,
    agentOptions: () => settings().agentOptions,
    gitStamp: readGitStamp,
    repositoryBase: async (folder) =>
      settings().machines.length > 0 ? readRepositoryBase(folder) : null,
  } satisfies Partial<RunStartDeps>;
  return new ApiGate({
    keys,
    daemon: async () => supervisor.getHandle() ?? (await supervisor.start()),
    snapshot: (folder) => runSnapshotOf(deps, folder),
    settings: () => runSettingsOf(settings()),
  });
}
