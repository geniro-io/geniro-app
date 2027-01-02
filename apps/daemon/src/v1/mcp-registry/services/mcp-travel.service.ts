import { Injectable, Logger } from '@nestjs/common';

import { buildChildEnv } from '../../agents/utils/child-env';
import { isExecutableOnPath } from '../../agents/utils/executable-on-path';
import { markOf } from '../../machines/utils/given-rows';
import { ProjectsService } from '../../projects/services/projects.service';
import type { McpSecretBundle, McpServerFile } from '../mcp-registry.types';
import { mcpServerFileText, secretNamesOf } from '../utils/mcp-server-file';
import {
  packed,
  switchedOff,
  type TravellingServer,
} from '../utils/mcp-travel';
import { McpAgentToolsService } from './mcp-agent-tools.service';
import { McpDiscoveryService } from './mcp-discovery.service';
import { McpOAuthService } from './mcp-oauth.service';
import { McpRegistryEventBus } from './mcp-registry-events.bus';
import { McpSecretsService } from './mcp-secrets.service';
import { McpServerRuntime } from './mcp-server-runtime.service';
import {
  listOfMac,
  mcpServerId,
  McpServerStoreService,
} from './mcp-server-store.service';

/** A sign-in is renewed this long before its end, so the machine never has one that ran out. */
const RENEW_AHEAD_MS = 2 * 60_000;
/** Nothing is asked for more often than this, however short a server makes its sign-ins. */
const RENEW_AT_MOST_MS = 30_000;
/** The CLIs' own files are read again this often. */
const CLI_SERVERS_MS = 10 * 60_000;

/** One list's server by name. */
export interface ServerPlace {
  project: string | null;
  name: string;
}

export interface TravellingServers {
  servers: TravellingServer[];
  /** Not known here at the moment, so what the machine has is left as it is. */
  unsure: ServerPlace[];
  /** Each server that stays, and why. */
  stayed: string[];
  /** When a sign-in among them is to be renewed; epoch ms. */
  again: number | null;
}

/**
 * Geniro's MCP servers on their way to a machine the user's chats run on, and
 * there. What renews a sign-in never leaves the Mac: the machine gets the
 * token of the hour.
 */
@Injectable()
export class McpTravel {
  private readonly logger = new Logger(McpTravel.name);
  private cliServers: { at: number; names: Promise<string[]> } | null = null;

  constructor(
    private readonly store: McpServerStoreService,
    private readonly secrets: McpSecretsService,
    private readonly oauth: McpOAuthService,
    private readonly runtime: McpServerRuntime,
    private readonly projects: ProjectsService,
    private readonly discovery: McpDiscoveryService,
    private readonly agentTools: McpAgentToolsService,
    private readonly events: McpRegistryEventBus,
  ) {}

  /** What the chats of these projects work with here, as another machine can run it. */
  async sharedWith(
    projectIds: readonly string[],
    /** Some chat there may use a sign-in: only then is one kept from running out. */
    used: boolean,
  ): Promise<TravellingServers> {
    const out: TravellingServers = {
      servers: [],
      unsure: [],
      stayed: [],
      again: null,
    };
    const everywhere = await this.packList(null, used, out);
    for (const project of projectIds) {
      const own = await this.packList(project, used, out);
      // Whatever becomes of a project's own server, the global one of its name is not that project's.
      const hidden = new Set([
        ...(await this.projects.mcpRegistryDisabled(project)),
        ...own.names,
      ]);
      for (const name of hidden) {
        if (own.going.has(name)) {
          continue;
        }
        const file = everywhere.going.get(name);
        if (file === undefined && everywhere.unsure.has(name)) {
          out.unsure.push({ project, name });
        }
        if (file !== undefined) {
          out.servers.push(
            withMark({
              project,
              file: switchedOff(file),
              env: {},
              headers: {},
              token: null,
            }),
          );
        }
      }
    }
    // A project's own come first: until they stand there, the global ones of their names would be its.
    out.servers = out.servers.toSorted(
      (a, b) => Number(a.project === null) - Number(b.project === null),
    );
    const cliServers = await this.keptByTheClis();
    if (cliServers.length > 0) {
      out.stayed.push(
        `${cliServers.join(', ')}: kept in the settings of an agent. Move ${cliServers.length === 1 ? 'it' : 'them'} to Geniro in Settings → MCP servers to have ${cliServers.length === 1 ? 'it' : 'them'} there too.`,
      );
    }
    return out;
  }

  onChanged(listener: () => void): () => void {
    const listening = this.events.allChanges().subscribe(({ reason }) => {
      if (reason === 'changed') {
        this.cliServers = null;
        listener();
      }
    });
    return () => listening.unsubscribe();
  }

  /**
   * On the machine: the server stands in that Mac's list. Its old keys go before
   * a new address comes, so none is ever sent to the other's.
   */
  async lay(
    geniroId: string,
    { project, file, env, headers, token }: TravellingServer,
  ): Promise<void> {
    const list = project ?? listOfMac(geniroId);
    const id = mcpServerId(list, file.name);
    const text = mcpServerFileText(file);
    const files = this.store.files(list);
    if ((await files.get(file.name))?.text !== text) {
      await this.secrets.delete(id);
      await files.write(file.name, text, { approve: true });
    }
    await this.secrets.write(id, {
      secrets: { env, headers },
      ...(token === null ? {} : { tokens: token }),
    });
    this.events.publish({ scope: list, reason: 'changed' });
  }

  async remove(
    geniroId: string,
    { project, name }: ServerPlace,
  ): Promise<void> {
    const list = project ?? listOfMac(geniroId);
    const id = mcpServerId(list, name);
    // The file last: while it stands, the next look sees that the removal is not over.
    await this.secrets.delete(id);
    await this.store.files(list).delete(name);
    this.runtime.forget(id);
  }

  /** How a server given here stands: not at all, or with the program it lacks. */
  async standing(
    geniroId: string,
    { project, name }: ServerPlace,
  ): Promise<{ lacks: string | null } | null> {
    const stored = await this.store
      .files(project ?? listOfMac(geniroId))
      .get(name);
    if (stored === null) {
      return null;
    }
    const command = stored.value?.enabled ? stored.value.command : undefined;
    return {
      lacks:
        command === undefined ||
        isExecutableOnPath(command, buildChildEnv().PATH)
          ? null
          : command,
    };
  }

  /** Puts a list's servers into `out`, and answers its names, the files that go and those whose keys were not read. */
  private async packList(
    project: string | null,
    used: boolean,
    out: TravellingServers,
  ): Promise<{
    names: ReadonlySet<string>;
    going: ReadonlyMap<string, McpServerFile>;
    unsure: ReadonlySet<string>;
  }> {
    const names = new Set<string>();
    const going = new Map<string, McpServerFile>();
    const unsure = new Set<string>();
    const files = this.store.files(project);
    for (const { key: name, value, state, hash } of await files.list()) {
      names.add(name);
      if (value === null || state !== 'approved' || !value.enabled) {
        continue;
      }
      const id = mcpServerId(project, name);
      let bundle: McpSecretBundle | null;
      try {
        if (used && value.auth === 'oauth') {
          await this.renew(id, value);
        }
        // An edit saves the keys and the address in one step, so they are read in one.
        bundle = !holdsSecrets(value)
          ? null
          : await files.whileSteady(name, (now) => {
              if (now?.hash !== hash) {
                throw new Error('it was changed meanwhile');
              }
              return this.secrets.read(id);
            });
      } catch (error) {
        this.logger.warn(`the keys of ${name} were not read: ${String(error)}`);
        out.unsure.push({ project, name });
        unsure.add(name);
        continue;
      }
      const ready = packed(value, bundle, buildChildEnv());
      if ('stays' in ready) {
        out.stayed.push(`${name} ${ready.stays}.`);
        continue;
      }
      const { accessToken, expiresAt, resource } = bundle?.tokens ?? {};
      const token =
        value.auth === 'oauth' &&
        accessToken !== undefined &&
        resource !== undefined
          ? {
              accessToken,
              resource,
              ...(expiresAt === undefined ? {} : { expiresAt }),
            }
          : null;
      if (used && token !== null && bundle?.tokens?.refreshToken) {
        out.again = sooner(out.again, token.expiresAt);
      }
      going.set(name, ready.file);
      out.servers.push(withMark({ project, ...ready, token }));
    }
    return { names, going, unsure };
  }

  /** A sign-in close to its end is renewed, as a turn here would do. */
  private async renew(id: string, server: McpServerFile): Promise<void> {
    const bundle = await this.secrets.read(id);
    if (bundle?.tokens !== undefined) {
      await this.oauth
        .accessToken(id, server, bundle, { aheadMs: RENEW_AHEAD_MS })
        .catch((error: unknown) => {
          this.logger.warn(`a sign-in was not renewed: ${String(error)}`);
        });
    }
  }

  private keptByTheClis(): Promise<string[]> {
    const now = Date.now();
    if (this.cliServers === null || now - this.cliServers.at > CLI_SERVERS_MS) {
      this.cliServers = {
        at: now,
        names: this.discovery.list(this.agentTools.profiles()).then(
          ({ servers }) =>
            servers
              .filter(({ sources }) =>
                sources.some(({ scope }) => scope === 'user'),
              )
              .map(({ name }) => name)
              .toSorted(),
          () => [],
        ),
      };
    }
    return this.cliServers.names;
  }
}

/** A list without keys is read without waking the Keychain. */
function holdsSecrets(server: McpServerFile): boolean {
  const { env, headers } = secretNamesOf(server);
  return server.auth === 'oauth' || env.length + headers.length > 0;
}

function withMark(server: Omit<TravellingServer, 'mark'>): TravellingServer {
  return { ...server, mark: markOf(server) };
}

function sooner(
  known: number | null,
  expiresAt: number | undefined,
): number | null {
  if (expiresAt === undefined) {
    return known;
  }
  const at = Math.max(
    expiresAt - RENEW_AHEAD_MS,
    Date.now() + RENEW_AT_MOST_MS,
  );
  return known === null ? at : Math.min(known, at);
}
