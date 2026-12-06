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

import { ProjectEventBus } from '../../projects/services/project-events.bus';
import { ProjectsService } from '../../projects/services/projects.service';
import type {
  CliProfileDirs,
  McpMoveResult,
  McpRegistryServer,
  McpSecretBundle,
  McpServerFile,
  McpServerInput,
} from '../mcp-registry.types';
import { literalSecretsOf, registryFileOf } from '../utils/mcp-cli-definition';
import {
  mcpServerFileText,
  secretNamesOf,
  signInOf,
  targetOf,
} from '../utils/mcp-server-file';
import { McpDiscoveryService, movedKey } from './mcp-discovery.service';
import { McpRegistryEventBus } from './mcp-registry-events.bus';
import { McpSecretsService } from './mcp-secrets.service';
import {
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

  constructor(
    private readonly store: McpServerStoreService,
    private readonly secrets: McpSecretsService,
    private readonly discovery: McpDiscoveryService,
    private readonly projects: ProjectsService,
    private readonly events: McpRegistryEventBus,
    private readonly projectBus: ProjectEventBus,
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

  async list(projectId: string | null): Promise<{
    servers: McpRegistryServer[];
    projectDisabled: string[];
  }> {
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
    };
  }

  /** Add saves the approved copy of exactly this file: the user wrote it. */
  async add(
    projectId: string | null,
    name: string,
    input: McpServerInput,
  ): Promise<McpRegistryServer> {
    if (projectId !== null) {
      await this.requireProject(projectId);
    }
    const { file, secrets } = fileOf(name, input, null);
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
    return this.wire(projectId, stored);
  }

  /** An edit needs review again, as a hand edit does. */
  async edit(
    projectId: string | null,
    name: string,
    baseHash: string,
    input: McpServerInput,
  ): Promise<McpRegistryServer> {
    const files = this.store.files(projectId);
    const current = await files.getOrThrow(name);
    const { file, secrets } = fileOf(name, input, current.value);
    const stored = await files.write(
      name,
      mcpServerFileText(file, current.text),
      { baseHash, approve: false },
    );
    await this.secrets.putSecrets(
      mcpServerId(projectId, name),
      secrets,
      secretNamesOf(file),
    );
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

  /** The file, its approved copy and its Keychain item. */
  async remove(projectId: string | null, name: string): Promise<boolean> {
    const removed = await this.store.files(projectId).delete(name);
    await this.secrets.delete(mcpServerId(projectId, name));
    return removed;
  }

  /**
   * Write each found server as a registry file — into the project whose folder
   * it came from, or the global list — approved as shown (Move approves the
   * command it showed). The CLI's own config is never touched.
   */
  async move(
    keys: readonly string[],
    toGlobal: boolean,
    profiles: CliProfileDirs,
  ): Promise<McpMoveResult> {
    const { candidates } = await this.discovery.candidates(profiles);
    const result: McpMoveResult = { moved: [], skipped: [] };
    for (const key of keys) {
      const candidate = candidates.find((c) => c.key === key && !c.moved);
      if (candidate === undefined) {
        result.skipped.push({ key, reason: 'No such server is left to move' });
        continue;
      }
      if (candidate.blocked !== null) {
        result.skipped.push({ key, reason: candidate.blocked });
        continue;
      }
      if (candidate.destination === 'no_project' && !toGlobal) {
        result.skipped.push({
          key,
          reason:
            'Its folder has no Geniro project — create one, or move it to the global list',
        });
        continue;
      }
      const projectId = toGlobal ? null : candidate.projectId;
      const files = this.store.files(projectId);
      const movedFrom = candidate.sources.map((source) => ({
        cli: source.cli,
        profile: source.profile,
        scope: source.scope,
        folder: source.folder,
        name: source.name,
      }));
      const existing = await files.get(candidate.name);
      if (existing !== null) {
        const own = new Set((existing.value?.movedFrom ?? []).map(movedKey));
        if (
          existing.value === null ||
          !movedFrom.some((from) => own.has(movedKey(from)))
        ) {
          result.skipped.push({
            key,
            reason: `${candidate.name} is already in your list`,
          });
          continue;
        }
        const server = existing.value;
        try {
          await files.update(candidate.name, existing.hash, (text) =>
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
          if (
            !(error instanceof BadRequestException) &&
            !(error instanceof ConflictException)
          ) {
            throw error;
          }
          result.skipped.push({ key, reason: error.message });
          continue;
        }
        result.moved.push(mcpServerId(projectId, candidate.name));
        continue;
      }
      const file = registryFileOf(
        candidate.name,
        candidate.definition,
        candidate.signIn,
        movedFrom,
      );
      try {
        await files.write(candidate.name, mcpServerFileText(file), {
          baseHash: null,
          approve: true,
        });
      } catch (error) {
        if (!(error instanceof BadRequestException)) {
          throw error;
        }
        result.skipped.push({ key, reason: error.message });
        continue;
      }
      result.moved.push(mcpServerId(projectId, candidate.name));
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
        `No key for ${name} is left in your CLIs' config`,
      );
    }
    await this.secrets.putSecrets(mcpServerId(projectId, name), {
      env,
      headers,
    });
    this.events.publish({ scope: projectId ?? 'global' });
    return this.wire(projectId, stored);
  }

  async setProjectDisabled(
    projectId: string,
    names: readonly string[],
  ): Promise<string[]> {
    const stored = await this.projects.setMcpRegistryDisabled(projectId, names);
    this.events.publish({ scope: projectId });
    return stored;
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
      await this.secrets.delete(mcpServerId(projectId, server.key));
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
    const secretNames =
      server === null ? { env: [], headers: [] } : secretNamesOf(server);
    const bundle: McpSecretBundle | null =
      secretNames.env.length + secretNames.headers.length === 0
        ? null
        : await this.secrets.read(id).catch(() => null);
    const secretsMissing = [
      ...secretNames.env.filter(
        (key) => bundle?.secrets?.env?.[key] === undefined,
      ),
      ...secretNames.headers.filter(
        (key) => bundle?.secrets?.headers?.[key] === undefined,
      ),
    ];
    const { status, detail } = statusOf(stored, secretsMissing);
    return {
      id,
      scope: projectId === null ? 'global' : 'project',
      projectId,
      name: stored.key,
      kind: server?.kind ?? null,
      target: server === null ? null : targetOf(server),
      signIn: server === null ? null : signInOf(server),
      approval: stored.state,
      status,
      detail,
      hash: stored.hash,
      text: stored.text,
      approvedText: stored.approvedText,
      secretNames,
      secretsMissing,
      movedFrom: server?.movedFrom ?? [],
      cliCopyOff: false,
      toolCount: null,
    };
  }
}

function statusOf(
  stored: StoredMcpServer,
  secretsMissing: readonly string[],
): Pick<McpRegistryServer, 'status' | 'detail'> {
  if (stored.value === null) {
    return { status: 'invalid', detail: stored.error };
  }
  if (!stored.value.enabled) {
    return { status: 'disabled', detail: null };
  }
  if (stored.state !== 'approved') {
    return {
      status: 'not_approved',
      detail:
        stored.state === 'changed'
          ? 'Changed since you approved it — Geniro runs nothing until you review it'
          : 'Not approved yet — Geniro runs nothing until you review it',
    };
  }
  if (secretsMissing.length > 0) {
    return {
      status: 'keys_missing',
      detail: `${secretsMissing.length} ${secretsMissing.length === 1 ? 'key is' : 'keys are'} not in the Keychain`,
    };
  }
  if (stored.value.auth === 'oauth') {
    return { status: 'needs_sign_in', detail: null };
  }
  return { status: 'not_checked', detail: null };
}

/** The file for an Add or an Edit, and the secret values that go to the Keychain. */
function fileOf(
  name: string,
  input: McpServerInput,
  current: McpServerFile | null,
): {
  file: McpServerFile;
  secrets: { env: Record<string, string>; headers: Record<string, string> };
} {
  const secrets = {
    env: {} as Record<string, string>,
    headers: {} as Record<string, string>,
  };
  const values = (
    entries: McpServerInput['env'],
    into: Record<string, string>,
    previous: McpServerFile['env'],
  ): McpServerFile['env'] => {
    if (entries === undefined || Object.keys(entries).length === 0) {
      return undefined;
    }
    const out: NonNullable<McpServerFile['env']> = {};
    for (const [key, entry] of Object.entries(entries)) {
      if (entry.secret) {
        out[key] = { secret: true };
        if (entry.value !== null && entry.value.length > 0) {
          into[key] = entry.value;
        }
      } else {
        const kept = previous?.[key];
        out[key] = entry.value ?? (typeof kept === 'string' ? kept : '');
      }
    }
    return out;
  };
  const remote = input.kind === 'remote';
  const file: McpServerFile = {
    name,
    kind: input.kind,
    ...(remote
      ? {
          url: input.url,
          transport: input.transport ?? 'auto',
          headers: values(input.headers, secrets.headers, current?.headers),
        }
      : {
          command: input.command,
          args: input.args?.length ? input.args : undefined,
          env: values(input.env, secrets.env, current?.env),
        }),
    auth: input.auth,
    ...(current?.oauth ? { oauth: current.oauth } : {}),
    enabled: input.enabled ?? current?.enabled ?? true,
    ...(current?.movedFrom ? { movedFrom: current.movedFrom } : {}),
  };
  return { file, secrets };
}
