import { randomUUID } from 'node:crypto';

import { Injectable, Logger } from '@nestjs/common';
import { BadRequestException } from '@packages/common';

import type {
  AgentMcpServerHealth,
  AgentMcpServerStatus,
} from '../../agents/adapters/adapter.types';
import { AgentAdapterRegistry } from '../../agents/services/agent-adapter.registry';
import { ProcessRegistry } from '../../agents/services/process-registry';
import { childProcessHandle } from '../../agents/utils/child-handle';
import { ensureFolderlessDir } from '../../agents/utils/folderless-dir';
import { resolveValidConfigDir } from '../../agents/utils/resolve-config-dir';
import { resolveValidCwd } from '../../agents/utils/resolve-cwd';
import type { LoginSession } from '../../auth/auth.types';
import { CliAuthService } from '../../auth/services/cli-auth.service';
import type { AgentKind } from '../../runs/runs.types';
import type {
  McpMovedFrom,
  McpServerFile,
  McpServerStatus,
  McpSignInStart,
  McpSignInState,
} from '../mcp-registry.types';
import { movedKey } from './mcp-discovery.service';
import { McpRegistryEventBus } from './mcp-registry-events.bus';
import {
  mcpServerId,
  McpServerStoreService,
  type StoredMcpServer,
} from './mcp-server-store.service';

/** A sign-in id the CLI's own login answers, apart from Geniro's own sign-ins. */
const CLI_SIGN_IN_PREFIX = 'cli-';

/** Worst first: the row shows the copy that needs the user most. */
const STATUS_ORDER: readonly McpServerStatus[] = [
  'needs_sign_in',
  'failed',
  'not_checked',
  'ready',
];

interface CopyReading {
  copy: McpMovedFrom;
  status: McpServerStatus;
  detail: string | null;
}

interface HeldReading {
  hash: string;
  at: string;
  copies: CopyReading[];
}

/** What a held server's row reads: the worst of its copies, as its CLI reported them. */
export interface HeldState {
  status: McpServerStatus;
  detail: string | null;
  checkedAt: string | null;
}

/**
 * Servers a CLI keeps (`heldBy`): Geniro lists them, asks the CLI itself how
 * each of its copies stands, and signs in through the CLI's own login. Geniro
 * never connects to them and never writes the CLI's config.
 */
@Injectable()
export class McpCliHeldService {
  private readonly logger = new Logger(McpCliHeldService.name);
  private readonly readings = new Map<string, HeldReading>();
  private readonly checks = new Map<string, Promise<void>>();
  private readonly signIns = new Map<
    string,
    { projectId: string | null; name: string; checked: Promise<void> | null }
  >();

  constructor(
    private readonly store: McpServerStoreService,
    private readonly adapters: AgentAdapterRegistry,
    private readonly processes: ProcessRegistry,
    private readonly cliAuth: CliAuthService,
    private readonly events: McpRegistryEventBus,
  ) {}

  /** Its state as last read from the CLI; a file not read since this launch, or since it changed, is read now behind the answer. */
  stateOf(projectId: string | null, stored: StoredMcpServer): HeldState {
    const id = mcpServerId(projectId, stored.key);
    const reading = this.readings.get(id);
    if (reading === undefined || reading.hash !== stored.hash) {
      if (!this.checks.has(id)) {
        void this.check(projectId, stored.key).catch((error: unknown) =>
          this.logger.debug(`${stored.key} was not checked: ${String(error)}`),
        );
      }
      return { status: 'not_checked', detail: null, checkedAt: null };
    }
    const worst = [...reading.copies].sort(
      (a, b) => STATUS_ORDER.indexOf(a.status) - STATUS_ORDER.indexOf(b.status),
    )[0];
    if (worst === undefined) {
      return {
        status: 'failed',
        detail: 'No CLI copy of it is left to ask',
        checkedAt: reading.at,
      };
    }
    return {
      status: worst.status,
      detail:
        worst.status === 'ready'
          ? null
          : this.copyDetail(stored.value, worst, reading.copies.length),
      checkedAt: reading.at,
    };
  }

  /** Ask the CLI how each copy stands. A check under way is joined. */
  check(projectId: string | null, name: string): Promise<void> {
    const id = mcpServerId(projectId, name);
    const running = this.checks.get(id);
    if (running !== undefined) {
      return running;
    }
    const check = this.runCheck(projectId, name).finally(() => {
      this.checks.delete(id);
    });
    this.checks.set(id, check);
    return check;
  }

  forget(id: string): void {
    this.readings.delete(id);
  }

  /** Whether a CLI keeps this server, so its sign-in is that CLI's. */
  async holds(projectId: string | null, name: string): Promise<boolean> {
    return (
      (await this.store.files(projectId).get(name))?.value?.heldBy !== undefined
    );
  }

  /** Start the CLI's own login for the copy that needs it, its default profile first. */
  async signIn(
    projectId: string | null,
    name: string,
  ): Promise<McpSignInStart> {
    const stored = await this.store.files(projectId).getOrThrow(name);
    const server = this.keptServer(stored);
    if (server === null) {
      throw new BadRequestException(
        'MCP_SERVER_NOT_HELD',
        `${name} is not an approved server a CLI keeps`,
      );
    }
    const id = mcpServerId(projectId, name);
    if (this.readings.get(id)?.hash !== stored.hash) {
      await this.check(projectId, name);
    }
    const copy = this.copyToSignIn(id, server);
    if (copy === null) {
      throw new BadRequestException(
        'MCP_SERVER_NO_COPY',
        `No ${this.cliName(server.heldBy)} copy of ${name} is left to sign in to`,
      );
    }
    const session = await this.cliAuth.startMcpLogin({
      agent: server.heldBy,
      server: copy.name,
      ...(copy.folder === null || copy.folder === undefined
        ? {}
        : { cwd: copy.folder }),
      ...(copy.profile === null ? {} : { configDir: copy.profile }),
    });
    const signInId = CLI_SIGN_IN_PREFIX + session.id;
    this.signIns.set(signInId, { projectId, name, checked: null });
    return {
      signInId,
      authorizeUrl: session.url?.startsWith('https://') ? session.url : null,
      redirectUri: '',
      clientRequired: null,
      browserOpened: true,
    };
  }

  /** Where one of these sign-ins stands; null for a sign-in id that is not one. A finished one is checked before it reads done. */
  async signInState(signInId: string): Promise<McpSignInState | null> {
    const record = this.signIns.get(signInId);
    if (record === undefined) {
      return null;
    }
    let session: LoginSession;
    try {
      session = this.cliAuth.status(signInId.slice(CLI_SIGN_IN_PREFIX.length));
    } catch (error) {
      this.logger.debug(`sign-in ${signInId} is gone: ${String(error)}`);
      this.signIns.delete(signInId);
      return { signInId, state: 'expired', error: null, problem: null };
    }
    switch (session.status) {
      case 'waiting':
      case 'needs_code':
      case 'verifying':
        return { signInId, state: 'waiting', error: null, problem: null };
      case 'cancelled':
        this.signIns.delete(signInId);
        return { signInId, state: 'expired', error: null, problem: null };
      case 'failed':
        this.signIns.delete(signInId);
        return {
          signInId,
          state: 'failed',
          error: session.message ?? 'The sign-in did not complete.',
          problem: null,
        };
      case 'succeeded':
        record.checked ??= this.checkAfterRunning(
          record.projectId,
          record.name,
        );
        await record.checked;
        this.signIns.delete(signInId);
        return { signInId, state: 'done', error: null, problem: null };
    }
  }

  /** Stop one of these sign-ins; false for a sign-in id that is not one. */
  cancel(signInId: string): boolean {
    if (!this.signIns.has(signInId)) {
      return false;
    }
    try {
      this.cliAuth.cancelLogin(signInId.slice(CLI_SIGN_IN_PREFIX.length));
    } catch (error) {
      this.logger.debug(`sign-in ${signInId} had ended: ${String(error)}`);
    }
    return true;
  }

  /** A fresh check: one under way may have started before the sign-in finished. */
  private async checkAfterRunning(
    projectId: string | null,
    name: string,
  ): Promise<void> {
    await this.checks.get(mcpServerId(projectId, name))?.catch(() => undefined);
    await this.check(projectId, name).catch((error: unknown) =>
      this.logger.debug(`${name} was not checked: ${String(error)}`),
    );
  }

  private async runCheck(
    projectId: string | null,
    name: string,
  ): Promise<void> {
    const id = mcpServerId(projectId, name);
    const stored = await this.store.files(projectId).getOrThrow(name);
    const server = this.keptServer(stored);
    if (server === null) {
      return;
    }
    const { heldBy } = server;
    const copies = await Promise.all(
      copiesOf(server).map(async (copy): Promise<CopyReading> => ({
        copy,
        ...statusOf(await this.probe(heldBy, copy)),
      })),
    );
    if ((await this.store.files(projectId).get(name))?.hash !== stored.hash) {
      return;
    }
    this.readings.set(id, {
      hash: stored.hash,
      at: new Date().toISOString(),
      copies,
    });
    this.events.publish({ scope: projectId ?? 'global', reason: 'checked' });
  }

  /** The server as its CLI keeps it: approved, and kept by a CLI the host admits; null otherwise, so nothing is spawned for it. */
  private keptServer(
    stored: StoredMcpServer,
  ): (McpServerFile & { heldBy: AgentKind }) | null {
    const server = stored.value;
    if (
      server?.heldBy === undefined ||
      stored.state !== 'approved' ||
      !this.adapters.for(server.heldBy).getConfig().mcp.catalogClient
    ) {
      return null;
    }
    return { ...server, heldBy: server.heldBy };
  }

  private async probe(
    agent: AgentKind,
    copy: McpMovedFrom,
  ): Promise<AgentMcpServerHealth | null> {
    try {
      const cwd =
        copy.folder === null || copy.folder === undefined
          ? ensureFolderlessDir()
          : resolveValidCwd(copy.folder);
      const configDir =
        copy.profile === null ? null : resolveValidConfigDir(copy.profile);
      return await this.adapters.for(agent).readMcpServerHealth(
        { cwd, server: copy.name, configDir },
        {
          onSpawn: (child, spawnInfo) =>
            this.processes.register(
              `mcp:held:${randomUUID()}`,
              childProcessHandle(child, spawnInfo),
            ),
        },
      );
    } catch (error) {
      this.logger.warn(
        `asking ${agent} about ${copy.name} failed: ${error instanceof Error ? error.message : String(error)}`,
      );
      return null;
    }
  }

  private copyToSignIn(id: string, server: McpServerFile): McpMovedFrom | null {
    const copies = copiesOf(server);
    const needing = new Set(
      (this.readings.get(id)?.copies ?? [])
        .filter((reading) => reading.status === 'needs_sign_in')
        .map((reading) => movedKey(reading.copy)),
    );
    const byDefaultFirst = (a: McpMovedFrom, b: McpMovedFrom): number =>
      Number(a.profile !== null) - Number(b.profile !== null);
    const needed = copies
      .filter((copy) => needing.has(movedKey(copy)))
      .sort(byDefaultFirst);
    return needed[0] ?? [...copies].sort(byDefaultFirst)[0] ?? null;
  }

  private copyDetail(
    server: McpServerFile | null,
    reading: CopyReading,
    copies: number,
  ): string {
    const cli = this.cliName(server?.heldBy ?? reading.copy.cli);
    const where =
      copies > 1 && reading.copy.profile !== null
        ? ` (profile ${lastSegment(reading.copy.profile)})`
        : '';
    switch (reading.status) {
      case 'needs_sign_in':
        return `Not signed in in ${cli}${where}`;
      case 'not_checked':
        return `${cli} did not say how it stands${where}`;
      default:
        return `${cli}: ${reading.detail ?? 'it does not connect'}${where}`;
    }
  }

  private cliName(agent: AgentKind): string {
    return this.adapters.for(agent).getConfig().identity.displayName;
  }
}

/** The copies a held server stands for: its keeping CLI's, as the move recorded them. */
export function copiesOf(server: McpServerFile): McpMovedFrom[] {
  return (server.movedFrom ?? []).filter(
    (from) => from.cli === server.heldBy && !from.name.startsWith('-'),
  );
}

const CLI_STATUS: Readonly<Record<AgentMcpServerStatus, McpServerStatus>> = {
  connected: 'ready',
  needs_auth: 'needs_sign_in',
  failed: 'failed',
  disabled: 'failed',
  pending: 'not_checked',
  loading: 'not_checked',
  unknown: 'not_checked',
};

function statusOf(health: AgentMcpServerHealth | null): {
  status: McpServerStatus;
  detail: string | null;
} {
  if (health === null) {
    return { status: 'failed', detail: 'it did not answer' };
  }
  return {
    status: CLI_STATUS[health.status],
    detail:
      health.status === 'disabled'
        ? (health.detail ?? 'switched off there')
        : health.detail,
  };
}

function lastSegment(path: string): string {
  return (
    path
      .split('/')
      .filter((part) => part !== '')
      .at(-1) ?? path
  );
}
