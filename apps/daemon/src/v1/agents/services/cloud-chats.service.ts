import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable, Logger } from '@nestjs/common';
import { BadRequestException, ConflictException } from '@packages/common';

import { environment } from '../../../environments';
import type { Run } from '../../runs/entity/run.entity';
import type { AgentKind } from '../../runs/runs.types';
import type { CloudTurn } from '../adapters/cloud/cloud.types';
import {
  CloudAgentsClient,
  CloudApiError,
} from '../adapters/cloud/cloud-agents.client';
import type {
  CloudModels,
  CloudPlace,
  CloudPlaces,
  CloudSource,
  RunCloud,
} from '../chat.types';
import { RunDao } from '../dao/run.dao';
import {
  CLOUD_LOCATION,
  type CloudState,
  newCloudState,
  readCloudState,
} from '../utils/cloud-state';
import { AgentAdapterRegistry } from './agent-adapter.registry';
import { AgentEventBus } from './agent-events.bus';
import { CloudKeys } from './cloud-keys.service';
import { NotifyBroker } from './notify.broker';
import { PullRequestCaptureService } from './pull-request-capture.service';

/** Where a new chat was asked to run, and what Electron main read of its folder. */
export interface CloudRequest {
  location: string | null | undefined;
  agent: AgentKind;
  configDir: string | null;
  folder: string | null;
  source: CloudSource | null | undefined;
}

/**
 * Chats that run in the vendor cloud of their CLI: whether one may start, what
 * its turns keep of the vendor's side, and what the windows are told of it.
 */
@Injectable()
export class CloudChatsService {
  private readonly logger = new Logger(CloudChatsService.name);
  /** `Settings.remoteWorkEnabled`, as Electron main last pushed it. */
  private enabled = false;
  private readonly reconnecting = new Set<string>();
  /** What the windows last heard of each chat's place: most rows change nothing they show. */
  private readonly told = new Map<string, string>();
  /** Chats with a turn in a cloud, which needs this Mac awake for nothing. */
  private readonly working = new Set<string>();
  private readonly changed = new Set<() => void>();

  constructor(
    private readonly adapters: AgentAdapterRegistry,
    private readonly keys: CloudKeys,
    private readonly runs: RunDao,
    private readonly em: EntityManager,
    private readonly bus: AgentEventBus,
    private readonly pullRequests: PullRequestCaptureService,
    private readonly notify: NotifyBroker,
  ) {}

  setEnabled(enabled: boolean): void {
    if (this.enabled !== enabled) {
      this.enabled = enabled;
      this.announceChange();
    }
  }

  /** Hears each change of which clouds a chat may run in. */
  onChanged(listener: () => void): () => void {
    this.changed.add(listener);
    return () => this.changed.delete(listener);
  }

  async places(): Promise<CloudPlaces> {
    if (!this.enabled) {
      return { enabled: false, places: [] };
    }
    const hasKey = (await this.keys.read().catch(() => null)) !== null;
    const places = await Promise.all(
      [...this.adapters.all()].map(
        async ([agent, adapter]): Promise<CloudPlace[]> => {
          const { cloud } = adapter.getConfig();
          return cloud.kind === 'unavailable'
            ? []
            : [
                {
                  agent,
                  label: cloud.label,
                  site: cloud.site,
                  needsKey: cloud.kind === 'agents-api',
                  hasKey: cloud.kind === 'agents-api' && hasKey,
                  unavailableReason: await adapter.cloudUnavailableReason(null),
                },
              ];
        },
      ),
    );
    return { enabled: true, places: places.flat() };
  }

  /** Keeps a key the vendor takes; one it refuses is not kept. */
  async setKey(key: string): Promise<void> {
    await new CloudAgentsClient({
      baseUrl: environment.cloudApiUrl,
      key: async () => key,
    })
      .check()
      .catch((error: unknown) => {
        const refused =
          error instanceof CloudApiError && [401, 403].includes(error.status);
        throw new BadRequestException(
          refused ? 'CLOUD_KEY_REFUSED' : 'CLOUD_NOT_REACHED',
          refused
            ? 'Cursor did not accept this key'
            : 'Cursor could not be asked about this key. Try again',
        );
      });
    await this.keys.write(key);
    this.announceChange();
  }

  async removeKey(): Promise<void> {
    await this.keys.remove();
    this.announceChange();
  }

  async models(
    agent: AgentKind,
    configDir: string | null,
  ): Promise<CloudModels> {
    const models = await this.adapters
      .for(agent)
      .listCloudModels(configDir)
      .catch((error: unknown) => {
        this.logger.warn(
          `${agent}: no cloud model list: ${error instanceof Error ? error.message : String(error)}`,
        );
        return [];
      });
    return { models: models.map(({ id, label }) => ({ id, label })) };
  }

  /**
   * The columns of a new chat for the place it was asked to run in, refused
   * before anything is written. Never falls back to this Mac.
   */
  async placeNew({
    location,
    agent,
    configDir,
    folder,
    source,
  }: CloudRequest): Promise<Pick<Run, 'location' | 'remoteState'>> {
    if (location === null || location === undefined) {
      return { location: null, remoteState: null };
    }
    const { cloud, identity } = this.adapters.for(agent).getConfig();
    if (location !== CLOUD_LOCATION || cloud.kind === 'unavailable') {
      throw new BadRequestException(
        'LOCATION_UNKNOWN',
        `${identity.shortName} cannot run in “${location}” on this Mac`,
      );
    }
    await this.assertUsable(agent, configDir);
    if (!source?.repositoryUrl) {
      throw new ConflictException(
        'CLOUD_NO_REPOSITORY',
        `${cloud.label} works on a repository, and this folder has none at “origin”`,
      );
    }
    // The CLI names the repository to its cloud by itself, and no branch.
    if (cloud.kind === 'cli' && !isOnGitHub(source.repositoryUrl)) {
      throw new ConflictException(
        'CLOUD_NO_REPOSITORY',
        `${cloud.label} takes repositories on github.com only`,
      );
    }
    if (cloud.kind === 'agents-api' && !source.pushed) {
      throw new ConflictException(
        'CLOUD_BRANCH_NOT_PUSHED',
        source.ref === null
          ? 'No branch is checked out here for the cloud to start from'
          : `The branch ${source.ref} is not at “origin” yet, so ${cloud.site} cannot start from it`,
      );
    }
    return {
      location,
      remoteState: JSON.stringify(
        newCloudState({
          agent,
          folder,
          repositoryUrl: source.repositoryUrl,
          ref: source.ref,
        }),
      ),
    };
  }

  /** Refuses a turn in a cloud that cannot take it now, naming the place. */
  async assertUsable(
    agent: AgentKind,
    configDir: string | null,
  ): Promise<void> {
    const adapter = this.adapters.for(agent);
    const { cloud } = adapter.getConfig();
    if (cloud.kind === 'unavailable') {
      return;
    }
    if (!this.enabled) {
      throw new ConflictException(
        'REMOTE_WORK_OFF',
        `This runs in ${cloud.label}, and remote work is turned off in Settings → General`,
      );
    }
    if (cloud.kind === 'agents-api' && (await this.keys.read()) === null) {
      throw new ConflictException(
        'CLOUD_KEY_MISSING',
        `${cloud.label} needs an API key. Add it in Settings → Agent apps`,
      );
    }
    const reason = await adapter.cloudUnavailableReason(configDir);
    if (reason !== null) {
      throw new ConflictException(
        'CLOUD_UNAVAILABLE',
        `${cloud.label} cannot be used: ${reason}`,
      );
    }
  }

  /** What the next turn of a cloud chat is given; undefined for one on this Mac. */
  async turnOf(
    runId: string,
    { attach }: { attach: boolean },
  ): Promise<CloudTurn | undefined> {
    const run = await this.runs.getById(runId, this.em.fork());
    const state = readCloudState(run?.remoteState ?? null);
    if (run === null || state === null) {
      return undefined;
    }
    return {
      state,
      attach,
      save: async (next) => {
        await this.runs.updateWithoutActivity(
          runId,
          { remoteState: JSON.stringify(next) },
          this.em.fork(),
        );
        this.announce(runId, next);
      },
      connection: (lost) => {
        if (lost) {
          this.reconnecting.add(runId);
        } else {
          this.reconnecting.delete(runId);
        }
        void this.announceStored(runId);
      },
      pullRequest: (url) => this.pullRequests.recordOpened(runId, url),
    };
  }

  /** Counts a turn as the cloud's until it is over. */
  holdWhile(runId: string, turn: Promise<void>): void {
    this.working.add(runId);
    void turn.finally(() => {
      this.working.delete(runId);
      this.told.delete(runId);
    });
  }

  isWorkingInCloud(runId: string): boolean {
    return this.working.has(runId);
  }

  wireOf(run: Pick<Run, 'id' | 'remoteState'>): RunCloud | null {
    const state = readCloudState(run.remoteState);
    return state === null ? null : this.wire(run.id, state);
  }

  /** Tells the windows what the state just written says of the chat's place. */
  announce(runId: string, state: CloudState): void {
    const cloud = this.wire(runId, state);
    const told = JSON.stringify(cloud);
    if (cloud !== null && this.told.get(runId) !== told) {
      this.told.set(runId, told);
      this.bus.publishRunStatus({ runId, status: null, cloud });
      if (cloud.outcome === 'asked') {
        const { shortName } = this.adapters
          .for(state.agent)
          .getConfig().identity;
        void this.notify.raiseByGeniro(
          runId,
          `${shortName} asked a question. Answer it in ${cloud.site}, then write here to go on.`,
        );
      }
    }
  }

  private async announceStored(runId: string): Promise<void> {
    const run = await this.runs.getById(runId, this.em.fork());
    const state = readCloudState(run?.remoteState ?? null);
    if (state !== null) {
      this.announce(runId, state);
    }
  }

  private announceChange(): void {
    for (const listener of this.changed) {
      listener();
    }
  }

  private wire(
    runId: string,
    { agent, url, repositoryUrl, branch, ref, outcome }: CloudState,
  ): RunCloud | null {
    const { cloud } = this.adapters.for(agent).getConfig();
    return cloud.kind === 'unavailable'
      ? null
      : {
          label: cloud.label,
          takesMessages: cloud.kind === 'agents-api',
          site: cloud.site,
          url,
          repositoryUrl,
          branch: branch ?? ref,
          outcome,
          reconnecting: this.reconnecting.has(runId),
        };
  }
}

function isOnGitHub(repositoryUrl: string): boolean {
  return /^(?:https:\/\/|ssh:\/\/git@|git@)github\.com[/:]/i.test(
    repositoryUrl,
  );
}
