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
  private readonly working = new Map<string, Promise<void>>();
  /** CLIs whose cloud is being closed: no new turn starts there meanwhile. */
  private readonly closing = new Set<AgentKind>();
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
    const places = await Promise.all(
      this.agents().map((agent) => this.placeOf(agent, null)),
    );
    return { enabled: true, places: places.filter((place) => place !== null) };
  }

  /** `agent`'s cloud as a chat under this CLI profile would find it; null when there is none to offer. */
  async placeOf(
    agent: AgentKind,
    configDir: string | null,
  ): Promise<CloudPlace | null> {
    const adapter = this.adapters.for(agent);
    const { cloud } = adapter.getConfig();
    if (!this.enabled || cloud.kind === 'unavailable') {
      return null;
    }
    const needsKey = cloud.kind === 'agents-api';
    const hasKey =
      needsKey && (await this.keys.read().catch(() => null)) !== null;
    return {
      agent,
      label: cloud.label,
      site: cloud.site,
      needsKey,
      hasKey,
      unavailableReason:
        needsKey && !hasKey
          ? 'It needs an API key'
          : await adapter.cloudUnavailableReason(configDir),
    };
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
    await this.assertFollows(key);
    await this.keys.write(key);
    this.announceChange();
  }

  /** A key of another account would leave the agents under this one where nothing here can stop them. */
  private async assertFollows(key: string): Promise<void> {
    if ((await this.keys.read()) === null) {
      return;
    }
    const client = new CloudAgentsClient({
      baseUrl: environment.cloudApiUrl,
      key: async () => key,
    });
    const agents = this.agentsOfKey();
    for (const run of await this.runs.listUnfinishedInCloud(this.em.fork())) {
      const state = readCloudState(run.remoteState);
      if (!state?.agentId || !agents.includes(state.agent)) {
        continue;
      }
      await client.agent(state.agentId).catch((error: unknown) => {
        if (
          error instanceof CloudApiError &&
          [401, 403, 404].includes(error.status)
        ) {
          throw new ConflictException(
            'CLOUD_KEY_OTHER_ACCOUNT',
            'This key is of another account, and an agent still works under the one you have. Remove that key first: Geniro stops its agents',
          );
        }
        throw new BadRequestException(
          'CLOUD_NOT_REACHED',
          'Cursor could not be asked about this key. Try again',
        );
      });
    }
  }

  async removeKey(): Promise<void> {
    await this.keys.remove();
    this.announceChange();
  }

  async models(
    agent: AgentKind,
    configDir: string | null,
  ): Promise<CloudModels> {
    const place = await this.placeOf(agent, configDir);
    if (place?.unavailableReason !== null) {
      return { models: [] };
    }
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
          ? 'This folder does not say which branch to start from: none is checked out, or “origin” names no default one. Run “git remote set-head origin --auto” there'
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
    const { cloud } = this.adapters.for(agent).getConfig();
    if (cloud.kind === 'unavailable') {
      return;
    }
    this.assertOpen(agent, cloud.label);
    const place = await this.placeOf(agent, configDir);
    if (place?.needsKey === true && !place.hasKey) {
      // A Keychain that refused says so itself.
      await this.keys.read();
      throw new ConflictException(
        'CLOUD_KEY_MISSING',
        `${cloud.label} needs an API key. Add it in Settings → Agent apps`,
      );
    }
    if (place?.unavailableReason) {
      throw new ConflictException(
        'CLOUD_UNAVAILABLE',
        `${cloud.label} cannot be used: ${place.unavailableReason}`,
      );
    }
  }

  private assertOpen(agent: AgentKind, label: string): void {
    if (!this.enabled) {
      throw new ConflictException(
        'REMOTE_WORK_OFF',
        `This runs in ${label}, and remote work is turned off in Settings → General`,
      );
    }
    if (this.closing.has(agent)) {
      throw new ConflictException(
        'CLOUD_UNAVAILABLE',
        `${label} cannot be used: its agents are being stopped`,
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
    if (!attach) {
      const { cloud } = this.adapters.for(state.agent).getConfig();
      this.assertOpen(
        state.agent,
        cloud.kind === 'unavailable' ? state.agent : cloud.label,
      );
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
    this.working.set(runId, turn);
    void turn.finally(() => {
      if (this.working.get(runId) === turn) {
        this.working.delete(runId);
        this.told.delete(runId);
      }
    });
  }

  /** Resolves once the turn this chat has in a cloud is over, its last write included. */
  async turnEnd(runId: string): Promise<void> {
    await this.working.get(runId)?.catch(() => undefined);
  }

  /** Lets no turn start in these clouds until the answer is called. */
  shut(agents: readonly AgentKind[]): () => void {
    const shut = agents.filter((agent) => !this.closing.has(agent));
    shut.forEach((agent) => this.closing.add(agent));
    return () => shut.forEach((agent) => this.closing.delete(agent));
  }

  /** The CLIs that have a cloud. */
  agents(): AgentKind[] {
    return [...this.adapters.all()].flatMap(([agent, adapter]) =>
      adapter.getConfig().cloud.kind === 'unavailable' ? [] : [agent],
    );
  }

  /** Those whose cloud the user's one key opens. */
  agentsOfKey(): AgentKind[] {
    return this.agents().filter(
      (agent) =>
        this.adapters.for(agent).getConfig().cloud.kind === 'agents-api',
    );
  }

  /** The user looked for themselves: a stop nobody confirmed is asked about no more. */
  async forgetStop(runId: string): Promise<void> {
    const em = this.em.fork();
    const run = await this.runs.getById(runId, em);
    const state = readCloudState(run?.remoteState ?? null);
    if (state !== null) {
      await this.runs.updateWithoutActivity(
        runId,
        { remoteState: JSON.stringify({ ...state, stopping: false }) },
        em,
      );
    }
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
