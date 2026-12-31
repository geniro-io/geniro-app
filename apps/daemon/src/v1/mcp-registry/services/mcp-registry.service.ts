import {
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@packages/common';
import type { Subscription } from 'rxjs';

import { AccountConnections } from '../../agents/services/account-connections.service';
import { ProjectEventBus } from '../../projects/services/project-events.bus';
import { ProjectsService } from '../../projects/services/projects.service';
import type {
  CliProfileDirs,
  McpCopyRef,
  McpMatchingCopies,
  McpMovedFrom,
  McpMoveItem,
  McpMoveResult,
  McpRegistryList,
  McpRegistryOverview,
  McpRegistryServer,
  McpSecretBundle,
  McpServerDefinition,
  McpServerFile,
  McpServerInput,
} from '../mcp-registry.types';
import {
  ISSUE_TRACKER_KINDS,
  ISSUE_TRACKERS,
  type IssueTrackerKind,
  trackerKindOf,
  trackerUrl,
} from '../utils/issue-trackers';
import {
  discoveredKeyOf,
  literalSecretsOf,
  registryFileOf,
} from '../utils/mcp-cli-definition';
import {
  mcpServerFileOf,
  mcpServerFileText,
  readMcpServerText,
  secretNamesOf,
  signInOf,
  targetOf,
} from '../utils/mcp-server-file';
import { moveProblemOf } from '../utils/move-problem';
import { McpDiscoveryService, movedKey } from './mcp-discovery.service';
import { McpOAuthService } from './mcp-oauth.service';
import { McpRegistryEventBus } from './mcp-registry-events.bus';
import { McpSecretsService } from './mcp-secrets.service';
import {
  McpServerRuntime,
  type McpServerState,
} from './mcp-server-runtime.service';
import {
  isForEveryProject,
  mcpServerId,
  McpServerStoreService,
  type StoredMcpServer,
} from './mcp-server-store.service';

/**
 * Geniro's own MCP server list — global and per project — and the move of the
 * servers the user's CLIs already define into it. Values marked secret live in
 * the Keychain item of their server; the files hold only the mark.
 */
@Injectable()
export class McpRegistryService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(McpRegistryService.name);
  private projectEvents: Subscription | null = null;
  private connecting: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly store: McpServerStoreService,
    private readonly secrets: McpSecretsService,
    private readonly discovery: McpDiscoveryService,
    private readonly projects: ProjectsService,
    private readonly events: McpRegistryEventBus,
    private readonly projectBus: ProjectEventBus,
    private readonly runtime: McpServerRuntime,
    private readonly oauth: McpOAuthService,
    private readonly accounts: AccountConnections,
  ) {}

  onModuleInit(): void {
    this.projectEvents = this.projectBus.allChanges().subscribe({
      next: ({ projectId }) => {
        void this.dropIfProjectGone(projectId).catch((error: unknown) =>
          this.logger.warn(
            `could not drop the MCP servers of project ${projectId}: ${String(error)}`,
          ),
        );
      },
    });
  }

  onModuleDestroy(): void {
    this.projectEvents?.unsubscribe();
  }

  async list(projectId: string | null): Promise<McpRegistryList> {
    const global = await this.store.files(null).list();
    const own =
      projectId === null
        ? []
        : await this.store.files(await this.requireProject(projectId)).list();
    const servers = await Promise.all([
      ...global.map((stored) => this.wire(null, stored)),
      ...own.map((stored) => this.wire(projectId, stored)),
    ]);
    return {
      servers,
      projectDisabled:
        projectId === null
          ? []
          : await this.projects.mcpRegistryDisabled(projectId),
      redirectUri: this.oauth.redirectUriIfReady(),
      accountConnections: this.accounts.offByAgent(),
    };
  }

  /**
   * Every place in one answer. The projects are read again after the files, so
   * one deleted meanwhile leaves neither its servers nor its name.
   */
  async overview(): Promise<McpRegistryOverview> {
    const before = await this.projects.mcpRegistryPlaces();
    const read = await Promise.all(
      [null, ...before.map((project) => project.id)].map(async (projectId) => {
        const stored = await this.store.files(projectId).list();
        return Promise.all(stored.map((file) => this.wire(projectId, file)));
      }),
    );
    const projects = await this.projects.mcpRegistryPlaces();
    const live = new Set(projects.map((project) => project.id));
    const servers = read
      .flat()
      .filter(
        (server) => server.projectId === null || live.has(server.projectId),
      );
    return {
      servers,
      projects,
      trackers: ISSUE_TRACKER_KINDS.map((kind) => ({
        kind,
        title: ISSUE_TRACKERS[kind].title,
        added: servers.some(
          (server) => server.projectId === null && server.tracker === kind,
        ),
      })),
      redirectUri: this.oauth.redirectUriIfReady(),
    };
  }

  async get(
    projectId: string | null,
    name: string,
  ): Promise<McpRegistryServer> {
    return this.wire(
      projectId,
      await this.store.files(projectId).getOrThrow(name),
    );
  }

  /** Add saves the approved copy of exactly this file: the user wrote it. */
  async add(
    projectId: string | null,
    name: string,
    input: McpServerInput,
    scopes?: readonly string[],
  ): Promise<McpRegistryServer> {
    if (projectId !== null) {
      await this.requireProject(projectId);
    }
    const { file, secrets } = mcpServerFileOf(name, input, null, scopes);
    const files = this.store.files(projectId);
    const stored = await files.write(name, mcpServerFileText(file), {
      baseHash: null,
      approve: true,
    });
    try {
      await this.putSecrets(mcpServerId(projectId, name), secrets);
    } catch (error) {
      await files.delete(name);
      throw error;
    }
    this.checkSoon(projectId, name);
    return this.wire(projectId, stored);
  }

  /**
   * The global connection to an issue tracker: the one there is, or a new one
   * asking for no more than `ISSUE_TRACKERS` names. One press at a time, so a
   * second finds what the first added.
   */
  connectTracker(kind: IssueTrackerKind): Promise<{ name: string }> {
    const connected = this.connecting
      .catch(() => undefined)
      .then(async () => {
        const servers = await this.store.files(null).list();
        const known = servers.find(
          (stored) => trackerKindOf(stored.value) === kind,
        );
        if (known !== undefined) {
          return { name: known.key };
        }
        const taken = new Set(servers.map((stored) => stored.key));
        let name: string = kind;
        for (let n = 2; taken.has(name); n += 1) {
          name = `${kind}-${n}`;
        }
        await this.add(
          null,
          name,
          { kind: 'remote', url: trackerUrl(kind), auth: 'oauth' },
          ISSUE_TRACKERS[kind].scopes,
        );
        return { name };
      });
    this.connecting = connected;
    return connected;
  }

  /**
   * An edit needs review again, as a hand edit does; a new address drops the
   * old sign-in. The file and the Keychain change together or not at all, so a
   * refused edit can be sent again as it is.
   */
  async edit(
    projectId: string | null,
    name: string,
    baseHash: string,
    input: McpServerInput,
  ): Promise<McpRegistryServer> {
    const files = this.store.files(projectId);
    const current = await files.getOrThrow(name);
    const { file, secrets, renamed } = mcpServerFileOf(
      name,
      input,
      current.value,
    );
    const id = mcpServerId(projectId, name);
    let undo: (() => Promise<void>) | null = null;
    const stored = await files
      .write(name, mcpServerFileText(file, current.text), {
        baseHash,
        approve: false,
        before: async () => {
          const held = (await this.secrets.read(id)) ?? {};
          await this.secrets.putSecrets(
            id,
            secrets,
            secretNamesOf(file),
            renamed,
          );
          undo = () => this.secrets.write(id, held);
        },
      })
      .catch(async (error: unknown) => {
        await undo?.();
        throw error;
      });
    await this.oauth
      .dropStaleTokens(projectId, name)
      .catch((error: unknown) =>
        this.logger.warn(
          `could not drop the old sign-in of ${name}; its next sign-in does: ${String(error)}`,
        ),
      );
    this.disconnectIfOff(projectId, stored);
    return this.wire(projectId, stored);
  }

  async approve(
    projectId: string | null,
    name: string,
    hash: string,
  ): Promise<McpRegistryServer> {
    return this.wire(
      projectId,
      await this.store.files(projectId).approve(name, hash),
    );
  }

  /** The global switch: on or off for every agent, its approval kept. */
  async setEnabled(
    projectId: string | null,
    name: string,
    enabled: boolean,
  ): Promise<McpRegistryServer> {
    const stored = await this.rewrite(projectId, name, (server) => ({
      ...server,
      enabled,
    }));
    this.disconnectIfOff(projectId, stored);
    return this.wire(projectId, stored);
  }

  /**
   * Whether the CLI keeps loading one copy of this server on Geniro's turns,
   * apart from the Geniro side; `on` null forgets that the copy is this
   * server's. A copy not named yet is named with the address it has now, so
   * one the CLI defines anew later is another server. Its approval is kept.
   */
  async setCopy(
    projectId: string | null,
    name: string,
    copy: McpCopyRef,
    on: boolean | null,
  ): Promise<McpRegistryServer> {
    const key = movedKey(copy);
    const current = (await this.store.files(projectId).getOrThrow(name)).value;
    const known = current?.movedFrom?.find((from) => movedKey(from) === key);
    const match =
      known?.match ??
      (copy.scope === 'plugin' || copy.scope === 'connector'
        ? undefined
        : (
            await this.discovery.copyIdentities(
              copy.cli,
              copy.profile,
              copy.folder === null || copy.folder === undefined
                ? []
                : [copy.folder],
            )
          ).get(key)?.identity);
    if (
      on !== null &&
      known === undefined &&
      match === undefined &&
      copy.scope !== 'plugin' &&
      copy.scope !== 'connector'
    ) {
      throw new BadRequestException(
        'MCP_COPY_NOT_FOUND',
        `${copy.name} was not found in ${copy.cli}’s own settings, so Geniro could not switch it`,
      );
    }
    const stored = await this.rewrite(projectId, name, (server) => {
      const rest = (server.movedFrom ?? []).filter(
        (from) => movedKey(from) !== key,
      );
      const next: McpMovedFrom[] =
        on === null
          ? rest
          : [
              ...rest,
              {
                cli: copy.cli,
                profile: copy.profile,
                scope: copy.scope,
                ...(copy.folder === null || copy.folder === undefined
                  ? {}
                  : { folder: copy.folder }),
                name: copy.name,
                ...(on ? { on: true } : {}),
                ...(match === undefined ? {} : { match }),
              },
            ];
      return { ...server, movedFrom: next.length === 0 ? undefined : next };
    });
    this.checkSoon(projectId, name);
    return this.wire(projectId, stored);
  }

  /**
   * The CLI copies of a URL or command line not given to a Geniro server yet,
   * for Add: each CLI's default profile ticked, the others not.
   */
  async matchingCopies(
    profiles: CliProfileDirs,
    definition: Pick<McpServerInput, 'kind' | 'url' | 'command' | 'args'>,
  ): Promise<McpMatchingCopies> {
    const identity = discoveredKeyOf(definition);
    const { candidates } = await this.discovery.candidates(profiles);
    return {
      copies: candidates.flatMap((candidate) =>
        candidate.definitions
          .filter(
            ({ source, definition: own }) =>
              !source.moved && discoveredKeyOf(own) === identity,
          )
          .map(({ source }) => ({
            ...source,
            ticked: source.profile === null,
          })),
      ),
    };
  }

  private async rewrite(
    projectId: string | null,
    name: string,
    change: (server: McpServerFile) => McpServerFile,
  ): Promise<StoredMcpServer> {
    return this.store.files(projectId).update(name, undefined, (text) => {
      const read = readMcpServerText(text, name);
      if (!read.ok) {
        throw new BadRequestException(
          'MCP_SERVER_INVALID',
          `${name} does not read: fix its file first`,
        );
      }
      return mcpServerFileText(change(read.value), text);
    });
  }

  private disconnectIfOff(
    projectId: string | null,
    stored: StoredMcpServer,
  ): void {
    if (stored.value?.enabled === false) {
      this.runtime.disconnect(mcpServerId(projectId, stored.key));
    }
  }

  /** The file, its approved copy and its Keychain item. */
  async remove(projectId: string | null, name: string): Promise<boolean> {
    const removed = await this.store.files(projectId).delete(name);
    const id = mcpServerId(projectId, name);
    await this.secrets.delete(id);
    this.runtime.forget(id);
    return removed;
  }

  /**
   * Reach a server right after its sign-in, with nothing kept from the
   * connections made before it: their 401 was for the sign-in it lacked.
   */
  async checkAfterSignIn(
    projectId: string | null,
    name: string,
  ): Promise<McpRegistryServer> {
    this.runtime.forget(mcpServerId(projectId, name));
    return this.check(projectId, name);
  }

  /**
   * Connect and list what it offers. `press` is the user's own Check again:
   * it connects on its own and waits for nothing begun before it. An agent's
   * check or a sign-in's is not one and joins a check under way.
   */
  async check(
    projectId: string | null,
    name: string,
    options: { press?: boolean; chatFolder?: string } = {},
  ): Promise<McpRegistryServer> {
    await this.runtime.check(projectId, name, undefined, options);
    return this.wire(
      projectId,
      await this.store.files(projectId).getOrThrow(name),
    );
  }

  /**
   * The delete-project dialog's other answer: the project's servers join the
   * global list instead of going with it — all of them or none. A name the
   * global list already has, or keys the Keychain will not give, refuses the
   * move before anything is written.
   */
  async moveProjectToGlobal(projectId: string): Promise<McpMoveResult> {
    const servers = await this.store.files(projectId).list();
    return this.relocate(
      projectId,
      null,
      servers.map((stored) => stored.key),
      (taken) =>
        `Nothing was moved: the global list already has ${taken.join(', ')}. Rename or delete ${taken.length === 1 ? 'that server' : 'those servers'} there first, or delete the project's servers with it.`,
    );
  }

  /**
   * One server into another place — the global list or a project — with its
   * keys, sign-in, CLI copies and approval. A CLI copy it names is then off
   * only on the turns of its new place.
   */
  async moveServer(
    fromProjectId: string | null,
    name: string,
    toProjectId: string | null,
  ): Promise<McpRegistryServer> {
    if (fromProjectId === toProjectId) {
      throw new BadRequestException(
        'MCP_MOVE_SAME_PLACE',
        `${name} is already there`,
      );
    }
    if (toProjectId !== null) {
      await this.requireProject(toProjectId);
    }
    await this.store.files(fromProjectId).getOrThrow(name);
    await this.relocate(fromProjectId, toProjectId, [name], () =>
      toProjectId === null
        ? `The global list already has ${name}. Rename or delete that one first.`
        : `That project already has its own ${name}. Rename or delete that one first.`,
    );
    this.checkSoon(toProjectId, name);
    return this.get(toProjectId, name);
  }

  /**
   * Gives a project a server of its own written from this one: the same file,
   * approved as the source is, and — only when asked — the same stored keys.
   * A sign-in is never copied (a renewal would spend the source's token), so
   * an OAuth server signs in there on its own.
   */
  async addToProject(
    fromProjectId: string | null,
    name: string,
    toProjectId: string,
    keepKeys: boolean,
  ): Promise<McpRegistryServer> {
    if (fromProjectId === toProjectId) {
      throw new BadRequestException(
        'MCP_MOVE_SAME_PLACE',
        `${name} is already there`,
      );
    }
    await this.requireProject(toProjectId);
    const source = await this.store.files(fromProjectId).getOrThrow(name);
    const target = this.store.files(toProjectId);
    if ((await target.get(name)) !== null) {
      throw new ConflictException(
        'MCP_NAME_TAKEN',
        `That project already has its own ${name}. Rename or delete that one first.`,
      );
    }
    let secrets: McpSecretBundle['secrets'];
    if (keepKeys) {
      try {
        secrets = (await this.secrets.read(mcpServerId(fromProjectId, name)))
          ?.secrets;
      } catch (error) {
        throw new BadRequestException(
          'MCP_KEYS_UNREADABLE',
          `Nothing was added: the keys of ${name} could not be read from the Keychain (${error instanceof Error ? error.message : String(error)}).`,
        );
      }
    }
    await target.write(name, source.text, {
      baseHash: null,
      approve: source.state === 'approved',
    });
    if (secrets !== undefined) {
      await this.secrets.write(mcpServerId(toProjectId, name), { secrets });
    }
    this.checkSoon(toProjectId, name);
    return this.get(toProjectId, name);
  }

  /**
   * Moves the named servers between two places, all of them or none: a name
   * the destination already has, or keys the Keychain will not give, refuses
   * the move before anything is written.
   */
  private async relocate(
    fromProjectId: string | null,
    toProjectId: string | null,
    names: readonly string[],
    takenMessage: (taken: string[]) => string,
  ): Promise<McpMoveResult> {
    const own = this.store.files(fromProjectId);
    const target = this.store.files(toProjectId);
    const servers = (await own.list()).filter((stored) =>
      names.includes(stored.key),
    );
    const taken: string[] = [];
    for (const stored of servers) {
      if ((await target.get(stored.key)) !== null) {
        taken.push(stored.key);
      }
    }
    if (taken.length > 0) {
      throw new ConflictException('MCP_NAME_TAKEN', takenMessage(taken));
    }
    const bundles = new Map<
      string,
      Awaited<ReturnType<McpSecretsService['read']>>
    >();
    for (const stored of servers) {
      try {
        bundles.set(
          stored.key,
          await this.secrets.read(mcpServerId(fromProjectId, stored.key)),
        );
      } catch (error) {
        throw new BadRequestException(
          'MCP_KEYS_UNREADABLE',
          `Nothing was moved: the keys of ${stored.key} could not be read from the Keychain (${error instanceof Error ? error.message : String(error)}).`,
        );
      }
    }
    const result: McpMoveResult = { moved: [], skipped: [] };
    for (const stored of servers) {
      const from = mcpServerId(fromProjectId, stored.key);
      const to = mcpServerId(toProjectId, stored.key);
      const bundle = bundles.get(stored.key);
      await target.write(stored.key, stored.text, {
        baseHash: null,
        approve: stored.state === 'approved',
      });
      if (bundle !== null && bundle !== undefined) {
        await this.secrets.write(to, bundle);
      }
      await own.delete(stored.key);
      await this.secrets.delete(from);
      this.runtime.forget(from);
      result.moved.push(to);
    }
    return result;
  }

  /**
   * Write each found server as a registry file — into the project whose folder
   * it came from, or the global list — approved as shown (Move approves the
   * command it showed). Only the chosen sources (by default the ticked ones)
   * go into `movedFrom`, so only their CLI copies are ever switched off; a
   * server already in Geniro with this definition just gains them. The CLI's
   * own config is never touched.
   */
  async move(
    items: readonly McpMoveItem[],
    profiles: CliProfileDirs,
  ): Promise<McpMoveResult> {
    const { candidates } = await this.discovery.candidates(profiles);
    const result: McpMoveResult = { moved: [], skipped: [] };
    const reached: { projectId: string | null; name: string }[] = [];
    for (const item of items) {
      const { key } = item;
      const toGlobal = item.toGlobal ?? false;
      const chosenProject = item.projectId ?? null;
      const candidate = candidates.find((c) => c.key === key && !c.moved);
      if (candidate === undefined) {
        result.skipped.push({ key, reason: 'No such server is left to move' });
        continue;
      }
      const chosen = candidate.sources.filter(
        (source) =>
          !source.moved &&
          (item.sources === undefined
            ? source.ticked
            : item.sources.includes(source.id)),
      );
      if (chosen.length === 0) {
        result.skipped.push({ key, reason: 'No profile of it is ticked' });
        continue;
      }
      if (candidate.blocked !== null) {
        result.skipped.push({ key, reason: candidate.blocked });
        continue;
      }
      if (
        candidate.destination === 'no_project' &&
        !toGlobal &&
        chosenProject === null
      ) {
        result.skipped.push({
          key,
          reason:
            'Its folder has no Geniro project — create one, or move it to the global list',
        });
        continue;
      }
      if (
        chosenProject !== null &&
        !(await this.projectExists(chosenProject))
      ) {
        result.skipped.push({ key, reason: 'That project no longer exists' });
        continue;
      }
      const projectId =
        chosenProject ?? (toGlobal ? null : candidate.projectId);
      const files = this.store.files(projectId);
      const movedFrom = chosen.map((source) => {
        const definition = candidate.definitions.find(
          (entry) => entry.source.id === source.id,
        )?.definition;
        return {
          cli: source.cli,
          profile: source.profile,
          scope: source.scope,
          folder: source.folder,
          name: source.name,
          ...(item.keepCopiesOn === true ? { on: true } : {}),
          ...(definition === undefined
            ? {}
            : { match: discoveredKeyOf(definition) }),
        };
      });
      const place = mcpServerId(projectId, '');
      const sameServer =
        item.name === undefined
          ? (candidate.heldIn
              .filter((id) => id.startsWith(place))
              .map((id) => id.slice(place.length))
              .find((held) => held !== '' && !held.includes('/')) ?? null)
          : null;
      const name = sameServer ?? item.name ?? candidate.name;
      const existing = await files.get(name);
      if (existing !== null) {
        const own = new Set((existing.value?.movedFrom ?? []).map(movedKey));
        if (
          existing.value === null ||
          (sameServer === null &&
            !candidate.sources.some((from) => own.has(movedKey(from))))
        ) {
          result.skipped.push({
            key,
            reason: `${name} is already in your list`,
          });
          continue;
        }
        const server = existing.value;
        try {
          await files.update(name, existing.hash, (text) =>
            mcpServerFileText(
              {
                ...server,
                movedFrom: [
                  ...(server.movedFrom ?? []),
                  ...movedFrom.filter((from) => !own.has(movedKey(from))),
                ],
              },
              text,
            ),
          );
        } catch (error) {
          const reason = moveProblemOf(error);
          if (reason === null) {
            throw error;
          }
          result.skipped.push({ key, reason });
          continue;
        }
        result.moved.push(mcpServerId(projectId, name));
        reached.push({ projectId, name });
        continue;
      }
      const file = registryFileOf(
        name,
        candidate.definition,
        candidate.signIn,
        movedFrom,
      );
      try {
        await files.write(name, mcpServerFileText(file), {
          baseHash: null,
          approve: true,
        });
      } catch (error) {
        const reason = moveProblemOf(error);
        if (reason === null) {
          throw error;
        }
        result.skipped.push({ key, reason });
        continue;
      }
      result.moved.push(mcpServerId(projectId, name));
      reached.push({ projectId, name });
    }
    for (const server of reached) {
      this.checkSoon(server.projectId, server.name);
    }
    return result;
  }

  /**
   * Copy the secret values a moved server's CLI config holds into its Keychain
   * item, read from that config at the press.
   */
  async copySecrets(
    projectId: string | null,
    name: string,
  ): Promise<McpRegistryServer> {
    const stored = await this.store.files(projectId).getOrThrow(name);
    if (stored.value === null) {
      throw new BadRequestException(
        'MCP_SERVER_INVALID',
        stored.error ?? 'invalid',
      );
    }
    const wanted = secretNamesOf(stored.value);
    const sources = stored.value.movedFrom ?? [];
    const from = new Set(sources.map(movedKey));
    const { candidates } = await this.discovery.candidates(
      sources.flatMap((source) =>
        source.profile === null
          ? []
          : [{ agentKind: source.cli, dir: source.profile }],
      ),
    );
    const env: Record<string, string> = {};
    const headers: Record<string, string> = {};
    for (const candidate of candidates) {
      for (const { source, definition } of candidate.definitions) {
        if (!from.has(movedKey(source))) {
          continue;
        }
        const found = literalSecretsOf(definition);
        for (const key of wanted.env) {
          if (found.env[key] !== undefined) {
            env[key] ??= found.env[key];
          }
        }
        for (const key of wanted.headers) {
          if (found.headers[key] !== undefined) {
            headers[key] ??= found.headers[key];
          }
        }
      }
    }
    if (Object.keys(env).length + Object.keys(headers).length === 0) {
      throw new BadRequestException(
        'MCP_SECRETS_NOT_FOUND',
        `No key for ${name} is left in your agent apps’ settings`,
      );
    }
    await this.secrets.putSecrets(mcpServerId(projectId, name), {
      env,
      headers,
    });
    this.events.publish({ scope: projectId ?? 'global', reason: 'changed' });
    this.checkSoon(projectId, name);
    return this.wire(projectId, stored);
  }

  /**
   * New values for secrets the server's file already names, typed by the user;
   * then a check with them when it is ready to run.
   */
  async setSecrets(
    projectId: string | null,
    name: string,
    values: { env?: Record<string, string>; headers?: Record<string, string> },
  ): Promise<McpRegistryServer> {
    const files = this.store.files(projectId);
    const stored = await files.getOrThrow(name);
    if (stored.value === null) {
      throw new BadRequestException(
        'MCP_SERVER_INVALID',
        stored.error ?? 'invalid',
      );
    }
    const names = secretNamesOf(stored.value);
    const env = values.env ?? {};
    const headers = values.headers ?? {};
    const unknown = [
      ...Object.keys(env).filter((key) => !names.env.includes(key)),
      ...Object.keys(headers).filter((key) => !names.headers.includes(key)),
    ];
    if (unknown.length > 0) {
      throw new BadRequestException(
        'MCP_SECRET_UNKNOWN',
        `${name} has no secret named ${unknown.join(', ')}`,
      );
    }
    if (Object.keys(env).length + Object.keys(headers).length === 0) {
      throw new BadRequestException(
        'MCP_SECRETS_EMPTY',
        `No new value for ${name}`,
      );
    }
    await this.secrets.putSecrets(mcpServerId(projectId, name), {
      env,
      headers,
    });
    this.events.publish({ scope: projectId ?? 'global', reason: 'changed' });
    await this.runtime.check(projectId, name).catch((error: unknown) => {
      if (!(error instanceof BadRequestException)) {
        throw error;
      }
    });
    return this.wire(projectId, await files.getOrThrow(name));
  }

  /**
   * The check an Add, a Move or a Copy key starts, so every client shows what
   * the server answered and the CLI's own copy goes off from the next turn once
   * Geniro has reached its copy (D13, D19). A server not ready to run (a
   * sign-in, keys still missing) is left unchecked.
   */
  private checkSoon(projectId: string | null, name: string): void {
    void this.runtime.check(projectId, name).catch((error: unknown) => {
      this.logger.debug(
        `${name} was not checked: ${error instanceof Error ? error.message : String(error)}`,
      );
    });
  }

  async setProjectDisabled(
    projectId: string,
    names: readonly string[],
  ): Promise<string[]> {
    const stored = await this.projects.setMcpRegistryDisabled(projectId, names);
    this.events.publish({ scope: projectId, reason: 'changed' });
    return stored;
  }

  private async projectExists(projectId: string): Promise<boolean> {
    return this.projects.get(projectId).then(
      () => true,
      (error: unknown) => {
        if (error instanceof NotFoundException) {
          return false;
        }
        throw error;
      },
    );
  }

  private async requireProject(projectId: string): Promise<string> {
    return (await this.projects.get(projectId)).id;
  }

  private async dropIfProjectGone(projectId: string): Promise<void> {
    const gone = await this.projects.get(projectId).then(
      () => false,
      (error: unknown) => {
        if (error instanceof NotFoundException) {
          return true;
        }
        throw error;
      },
    );
    if (!gone) {
      return;
    }
    const stored = await this.store.files(projectId).list();
    for (const server of stored) {
      const id = mcpServerId(projectId, server.key);
      await this.secrets.delete(id);
      this.runtime.forget(id);
    }
    await this.store.removeProject(projectId);
  }

  private async putSecrets(
    id: string,
    secrets: { env: Record<string, string>; headers: Record<string, string> },
  ): Promise<void> {
    if (
      Object.keys(secrets.env).length + Object.keys(secrets.headers).length >
      0
    ) {
      await this.secrets.putSecrets(id, secrets);
    }
  }

  private async wire(
    projectId: string | null,
    stored: StoredMcpServer,
  ): Promise<McpRegistryServer> {
    const id = mcpServerId(projectId, stored.key);
    const server = stored.value;
    // Read before the state: a check ending in between then shows its outcome.
    const checking = this.runtime.checking(id);
    const state = await this.runtime.stateOf(projectId, stored, true);
    return {
      id,
      checking,
      scope: isForEveryProject(projectId) ? 'global' : 'project',
      projectId,
      name: stored.key,
      kind: server?.kind ?? null,
      target: server === null ? null : targetOf(server),
      signIn: server === null ? null : signInLabelOf(server, state),
      approval: stored.state,
      hash: stored.hash,
      text: stored.text,
      definition: server === null ? null : definitionOf(server),
      approvedText: stored.approvedText,
      secretNames:
        server === null ? { env: [], headers: [] } : secretNamesOf(server),
      movedFrom: server?.movedFrom ?? [],
      tracker: trackerKindOf(server),
      signedIn: await this.runtime.signedIn(projectId, stored),
      ...this.runtime.rowFields(state, server),
    };
  }
}

/**
 * A server moved with an unknown sign-in reads as what its connection showed,
 * and one set to keys or none that offers its own sign-in as OAuth.
 */
function signInLabelOf(
  server: McpServerFile,
  { status, signInOffered }: McpServerState,
): McpRegistryServer['signIn'] {
  const label = signInOf(server);
  if (signInOffered) {
    return 'oauth';
  }
  if (label !== 'unknown') {
    return label;
  }
  return status === 'ready'
    ? 'none'
    : status === 'needs_sign_in'
      ? 'oauth'
      : label;
}

function definitionOf(server: McpServerFile): McpServerDefinition {
  return {
    kind: server.kind,
    ...(server.url === undefined ? {} : { url: server.url }),
    ...(server.transport === undefined ? {} : { transport: server.transport }),
    ...(server.command === undefined ? {} : { command: server.command }),
    ...(server.args === undefined ? {} : { args: server.args }),
    ...(server.env === undefined ? {} : { env: server.env }),
    ...(server.headers === undefined ? {} : { headers: server.headers }),
    auth: server.auth,
  };
}
