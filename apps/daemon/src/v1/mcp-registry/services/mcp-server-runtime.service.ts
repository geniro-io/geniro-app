import { createHash } from 'node:crypto';
import { homedir } from 'node:os';

import type { Client } from '@modelcontextprotocol/client';
import {
  Injectable,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { BadRequestException } from '@packages/common';
import type { Subscription } from 'rxjs';

import { SECRETS_NOUN } from '../../../utils/host-noun';
import { buildChildEnv } from '../../agents/utils/child-env';
import { registerSecret } from '../../diagnostics/utils/redact';
import { allTools } from '../../mcp/utils/gateway-tool-names';
import { ProjectsService } from '../../projects/services/projects.service';
import {
  MCP_SIGN_IN_OFFER_AUTHS,
  type McpRegistryServer,
  type McpSecretBundle,
  type McpServerFile,
  type McpServerStatus,
} from '../mcp-registry.types';
import { isAccessRefused } from '../utils/connection-problem';
import { fillEnvReferences } from '../utils/env-references';
import { gatewayDropsOf } from '../utils/gateway-drops';
import { secretNamesOf } from '../utils/mcp-server-file';
import { inOwnFolder } from '../utils/own-folder-launch';
import { looksSecret } from '../utils/secret-like';
import { SilentServerRetries } from '../utils/silent-server-retries';
import {
  McpClientPool,
  type McpConnectionOutcome,
  type McpServerLaunch,
  type McpUseOptions,
} from './mcp-client-pool.service';
import { McpFolderLists } from './mcp-folder-lists';
import { McpOAuthService } from './mcp-oauth.service';
import { McpRegistryEventBus } from './mcp-registry-events.bus';
import { McpSecretsService } from './mcp-secrets.service';
import {
  type McpListKind,
  McpServerListsStore,
} from './mcp-server-lists.store';
import { mcpServerPlaceOf, mcpServerScopeOf } from './mcp-server-store.service';
import {
  isForEveryProject,
  mcpServerId,
  McpServerStoreService,
  type StoredMcpServer,
} from './mcp-server-store.service';

/** What a server offered when it was last checked. */
export interface McpServerInventory {
  tools: number;
  prompts: number;
  resources: number;
  /** The extension ids the server declared. */
  extensions: string[];
}

/** A server's state as a row and a turn read it. */
export interface McpServerState {
  status: McpServerStatus;
  detail: string | null;
  secretsMissing: string[];
  outcome: McpConnectionOutcome | null;
  inventory: McpServerInventory | null;
  /** The outcome is the one kept from an earlier launch, not seen since this one began. */
  remembered: boolean;
  /** A server set to keys or none answered 401 and publishes an OAuth sign-in: it signs in instead. */
  signInOffered: boolean;
  signInProblem: McpRegistryServer['signInProblem'];
  signInRefused: McpRegistryServer['signInRefused'];
  /** It worked before and is being tried again by itself: the user is not told yet. */
  retrying: boolean;
}

/** States in which the gateway still offers a server: it may be reached. */
const OFFERED: ReadonlySet<McpServerStatus> = new Set([
  'ready',
  'not_checked',
  'failed',
]);

/**
 * States in which a moved server's CLI copies are switched off on Geniro's
 * turns: its Geniro copy is ready and was last reached (D13, D19). Not yet
 * reached since the daemon started, or since its file or keys changed, keeps
 * the CLI copy on, so no turn loses a server — a state kept from an earlier
 * launch included.
 */
const SWITCHES_CLI_OFF: ReadonlySet<McpServerStatus> = new Set(['ready']);

export const isOfferedStatus = (status: McpServerStatus): boolean =>
  OFFERED.has(status);
export const switchesCliOff = (
  state: Pick<McpServerState, 'status' | 'remembered'>,
): boolean => SWITCHES_CLI_OFF.has(state.status) && !state.remembered;
/** Offered to turns, but not reached since this launch began or its file or keys changed. */
export const isUnreached = (
  state: Pick<McpServerState, 'status' | 'remembered'>,
): boolean =>
  isOfferedStatus(state.status) &&
  (state.remembered || state.status === 'not_checked');

/** The last connection of this launch failed: a second try may get an answer. */
export const connectionFailed = (
  state: Pick<McpServerState, 'status' | 'outcome' | 'remembered'>,
): boolean =>
  state.status === 'failed' && state.outcome?.ok === false && !state.remembered;

/** Keychain reads behind a turn's server list are kept this long. */
const SECRETS_CACHE_MS = 30_000;

const KEYCHAIN_NOT_ANSWERING =
  'macOS isn’t giving Geniro the keys saved for this server, so Geniro can’t use it. Restarting your Mac usually fixes this';

const NETWORK_HINT = 'check your network, others failed too';

/** The advice goes before the address, which a row cuts off when it is long; a turn's note keeps only the clause before the first dash. */
function withNetworkHint(error: string): string {
  const [what, ...place] = error.split(' — ');
  return [what, NETWORK_HINT, ...place].join(' — ');
}

interface StoredSecrets {
  bundle: McpSecretBundle | null;
  /** The Keychain failed to answer, so whether it holds anything is unknown. */
  unreadable: boolean;
}

/**
 * What it takes to run a registry server: its state (approval, keys, sign-in,
 * last connection), its launch — the URL and headers, or the command and its
 * env, secret values from the Keychain — and the Check press.
 */
@Injectable()
export class McpServerRuntime implements OnModuleInit, OnModuleDestroy {
  private readonly inventories = new Map<
    string,
    { revision: string; inventory: McpServerInventory }
  >();
  private readonly checks = new Map<string, Promise<void>>();
  private readonly checkStarts = new Map<string, number>();
  /** Servers whose check under way began with a press. */
  private readonly pressedChecks = new Set<string>();
  private readonly bundles = new Map<
    string,
    { at: number; read: Promise<StoredSecrets> }
  >();
  private readonly settling = new Map<string, Promise<void>>();
  /** The question each refused connection led to: its outcome and the check that made it both want the answer. */
  private readonly offerAsks = new WeakMap<
    McpConnectionOutcome,
    Promise<boolean>
  >();
  /** Each server's revision when this launch first read it: a kept outcome holds only while it stays. */
  private readonly launchRevisions = new Map<string, string>();
  private readonly folderLists = new McpFolderLists();
  readonly silentRetries = new SilentServerRetries(
    (id) => this.tryAgain(id),
    (id) => {
      this.keepOutcome(id);
      this.events.publish({ scope: mcpServerScopeOf(id), reason: 'checked' });
    },
  );
  /** Ends with the last try of a command server: one starts at a time, so a busy Mac is not given them all at once. */
  private commandTries: Promise<void> = Promise.resolve();
  private changes: Subscription | null = null;
  private stopOutcomes: (() => void) | null = null;

  constructor(
    private readonly store: McpServerStoreService,
    private readonly secrets: McpSecretsService,
    private readonly pool: McpClientPool,
    private readonly projects: ProjectsService,
    private readonly events: McpRegistryEventBus,
    private readonly oauth: McpOAuthService,
    private readonly lists: McpServerListsStore,
  ) {}

  onModuleInit(): void {
    this.changes = this.events
      .allChanges()
      .subscribe(() => this.bundles.clear());
    this.stopOutcomes = this.pool.onOutcome((id) => {
      const outcome = this.pool.lastOutcome(id);
      if (outcome !== undefined && this.pool.failureMayPass(id)) {
        this.silentRetries.start(
          id,
          this.lists.answered(id, outcome.definition) &&
            this.lists.knownOutcome(id, outcome.definition)?.ok !== false,
        );
      } else {
        this.silentRetries.stop(id);
      }
      this.keepOutcome(id);
      this.events.publish({ scope: mcpServerScopeOf(id), reason: 'checked' });
      void this.settleIfRefused(id).catch(() => undefined);
      void this.askSignInOfferIfRefused(id)
        .then((asked) => {
          if (asked) {
            this.events.publish({
              scope: mcpServerScopeOf(id),
              reason: 'checked',
            });
          }
        })
        .catch(() => undefined);
    });
  }

  onModuleDestroy(): void {
    this.changes?.unsubscribe();
    this.stopOutcomes?.();
    this.silentRetries.stopAll();
  }

  /**
   * `fresh` reads the Keychain now (a row the user is looking at); a turn's
   * server list may use a read up to {@link SECRETS_CACHE_MS} old.
   */
  async stateOf(
    projectId: string | null,
    stored: StoredMcpServer,
    fresh = false,
  ): Promise<McpServerState> {
    const id = mcpServerId(projectId, stored.key);
    const server = stored.value;
    if (server === null) {
      return this.state('invalid', stored.error, [], null, null);
    }
    if (!server.enabled) {
      return this.state('disabled', null, [], null, null);
    }
    if (stored.state !== 'approved') {
      return this.state(
        'not_approved',
        stored.state === 'changed'
          ? 'Changed since you approved it — Geniro runs nothing until you review it'
          : 'Not approved yet — Geniro runs nothing until you review it',
        [],
        null,
        null,
      );
    }
    const { bundle, unreadable } = await this.bundleOf(id, server, fresh);
    if (unreadable) {
      return this.state('failed', KEYCHAIN_NOT_ANSWERING, [], null, null);
    }
    const missing = missingSecrets(server, bundle);
    if (missing.length > 0) {
      return this.state(
        'keys_missing',
        `${missing.length} ${missing.length === 1 ? 'key is' : 'keys are'} not in ${SECRETS_NOUN}`,
        missing,
        null,
        null,
      );
    }
    const unset = unsetVariablesOf(server);
    if (unset.length > 0) {
      return this.state('failed', variablesNotSet(unset), [], null, null);
    }
    const signIn =
      server.auth === 'oauth'
        ? this.oauth.signInProblem(id, server, bundle)
        : null;
    if (signIn?.final === true) {
      return {
        ...this.state('needs_sign_in', signIn.detail, [], null, null),
        signInProblem: signIn.problem,
      };
    }
    const revision = revisionOf(id, stored, bundle);
    const live = this.pool.lastOutcome(id);
    const current =
      live === undefined
        ? this.rememberedOutcome(id, stored.hash, revision)
        : live.revision === revision
          ? live
          : null;
    const remembered = current !== null && current !== live;
    const inventory = this.inventoryOf(id, stored.hash, revision, current);
    if (current?.unauthorized === true) {
      if (server.auth !== 'oauth') {
        if (
          server.kind === 'remote' &&
          MCP_SIGN_IN_OFFER_AUTHS.includes(server.auth) &&
          this.oauth.signInOffered(id, server.url ?? '')
        ) {
          const offered = this.oauth.signInProblem(id, server, bundle);
          return {
            ...this.state(
              'needs_sign_in',
              offered?.detail ?? 'Not signed in',
              [],
              current,
              null,
              remembered,
            ),
            signInOffered: true,
            signInProblem: offered?.problem ?? null,
          };
        }
        const keys = secretNamesOf(server);
        return this.state(
          'needs_sign_in',
          keysNotAccepted(stored.key, [...keys.env, ...keys.headers]),
          [],
          current,
          null,
          remembered,
        );
      }
      const token = bundle?.tokens?.accessToken;
      // The refused connection may have sent the token a renewal has replaced since.
      if (token !== undefined && current.key === signedKey(revision, token)) {
        this.oauth.markRejected(id, token);
      }
      if (signIn === null) {
        return {
          ...this.state(
            'failed',
            'The server refused the sign-in',
            [],
            current,
            inventory,
            remembered,
          ),
          signInRefused: 'refused',
        };
      }
    }
    if (signIn !== null) {
      return {
        ...this.state(
          'failed',
          signIn.detail,
          [],
          current,
          inventory,
          remembered,
        ),
        retrying: this.silentRetries.quiet(id),
      };
    }
    const status =
      current === null ? 'not_checked' : current.ok ? 'ready' : 'failed';
    return {
      ...this.state(
        status,
        current?.error && !remembered && this.pool.networkLooksDown(id)
          ? withNetworkHint(current.error)
          : (current?.error ?? null),
        [],
        current,
        inventory,
        remembered,
      ),
      retrying: status === 'failed' && this.silentRetries.quiet(id),
      signInRefused:
        server.auth !== 'oauth'
          ? null
          : status !== 'failed'
            ? this.oauth.signInRefusal(id)
            : isAccessRefused(current?.error ?? null)
              ? 'refused'
              : null,
    };
  }

  /** Whether Geniro holds a sign-in for the server's current URL, as far as it can tell. */
  async signedIn(
    projectId: string | null,
    stored: StoredMcpServer,
  ): Promise<boolean> {
    const server = stored.value;
    if (
      server === null ||
      server.kind !== 'remote' ||
      server.auth !== 'oauth'
    ) {
      return false;
    }
    const id = mcpServerId(projectId, stored.key);
    const { bundle, unreadable } = await this.bundleOf(id, server);
    if (unreadable) {
      return true;
    }
    const problem = this.oauth.signInProblem(id, server, bundle);
    return problem === null || !problem.final;
  }

  /**
   * How to reach a server for a turn in `folder`, or why it cannot be. A press
   * that reads for itself (`reading`) is refused before any key is used once the
   * file is not its `definition` any more, and renews no sign-in once it is over.
   */
  async launch(
    projectId: string | null,
    name: string,
    folder: string,
    pressed = false,
    reading?: { definition: string; signal: AbortSignal },
  ): Promise<McpServerLaunch> {
    const stored = await this.store.files(projectId).getOrThrow(name);
    if (reading !== undefined && stored.hash !== reading.definition) {
      throw new BadRequestException(
        'MCP_SERVER_NOT_READY',
        `${name} was changed meanwhile`,
      );
    }
    const state = await this.stateOf(projectId, stored, true);
    const askedAgain =
      pressed &&
      state.status === 'needs_sign_in' &&
      stored.value?.auth !== 'oauth';
    if (
      (!isOfferedStatus(state.status) && !askedAgain) ||
      stored.value === null
    ) {
      throw new BadRequestException(
        'MCP_SERVER_NOT_READY',
        `${name} is not ready: ${state.detail ?? state.status.replace(/_/g, ' ')}`,
      );
    }
    const id = mcpServerId(projectId, name);
    const server = stored.value;
    const { bundle, unreadable } = await this.store
      .files(projectId)
      .whileSteady(name, (now) => {
        if (now?.hash !== stored.hash) {
          throw new BadRequestException(
            'MCP_SERVER_NOT_READY',
            `${name} was changed meanwhile`,
          );
        }
        return this.bundleOf(id, server);
      });
    if (unreadable) {
      throw new BadRequestException(
        'MCP_SERVER_NOT_READY',
        `${name} is not ready: ${KEYCHAIN_NOT_ANSWERING}`,
      );
    }
    const unset = unsetVariablesOf(server);
    if (unset.length > 0) {
      throw new BadRequestException(
        'MCP_SERVER_NOT_READY',
        `${name} is not ready: ${variablesNotSet(unset)}`,
      );
    }
    const revision = revisionOf(id, stored, bundle);
    const secrets = secretValuesOf(bundle);
    if (server.kind === 'remote') {
      const headers = valuesOf(
        server.headers,
        bundle?.secrets?.headers,
        secrets,
      );
      let key = revision;
      if (server.auth === 'oauth') {
        const token = await this.oauth
          .accessToken(id, server, bundle, { signal: reading?.signal })
          .catch((error: unknown) => {
            if (this.oauth.renewalMayPass(id)) {
              this.silentRetries.start(
                id,
                this.lists.answered(id, stored.hash) &&
                  state.status !== 'failed',
              );
            }
            throw error;
          });
        headers.Authorization = `Bearer ${token}`;
        secrets.push(token);
        key = signedKey(revision, token);
      }
      return {
        id,
        revision,
        definition: stored.hash,
        key,
        secrets,
        remote: {
          url: server.url ?? '',
          transport: server.transport ?? 'auto',
          headers,
        },
      };
    }
    const command = {
      id,
      command: server.command ?? '',
      args: server.args ?? [],
      env: valuesOf(server.env, bundle?.secrets?.env, secrets),
      folder,
    };
    return {
      id,
      revision,
      definition: stored.hash,
      key: `${revision}\u0000${folder}`,
      secrets,
      command: isForEveryProject(projectId)
        ? inOwnFolder(command, this.store.npxDir)
        : command,
    };
  }

  use<T>(
    launch: McpServerLaunch,
    work: (client: Client, generation: number) => Promise<T>,
    options?: Pick<McpUseOptions<T>, 'listOnly' | 'wordless'>,
  ): Promise<T> {
    return this.pool.use(launch, work, options);
  }

  /** A list the server gave, kept across launches for when it is slow or stops answering. */
  rememberList(
    launch: McpServerLaunch,
    kind: McpListKind,
    value: unknown,
  ): void {
    this.lists.remember(launch.id, launch.definition, kind, value);
    if (launch.command !== undefined) {
      this.folderLists.remember(
        launch.key,
        kind,
        value,
        this.pool.idleWindowMs,
      );
    }
  }

  /** The last connection to this file and these keys failed. */
  lastFailed(launch: McpServerLaunch): boolean {
    const outcome = this.pool.lastOutcome(launch.id);
    return outcome?.revision === launch.revision && !outcome.ok;
  }

  /** What this command server listed in this folder within the idle window; undefined when it is to be asked. */
  keptInFolder(launch: McpServerLaunch, kind: McpListKind): unknown {
    if (
      launch.command === undefined ||
      this.pool.isOpen(launch) ||
      this.lastFailed(launch)
    ) {
      return undefined;
    }
    return this.folderLists.fresh(launch.key, kind, this.pool.idleWindowMs);
  }

  /** What {@link rememberList} kept for this file, or null. */
  knownList(launch: McpServerLaunch, kind: McpListKind): unknown {
    return this.lists.known(launch.id, launch.definition, kind);
  }

  /**
   * Connect and list what the server offers — the user's press (Check, Move,
   * Copy key), or a turn about to run with it (`folder`, the turn's), so an
   * outbound call. A check already under way is joined; when it leaves the
   * server as it is now unreached, or fails, the joiner's own runs after it.
   * The Check press joins only a check a press began: a turn's or an Add's
   * began earlier, so its deadline would end before the press's own wait, and
   * its error would be shown as the press's. A press connects on its own.
   * `whileSilent` is one of {@link SilentServerRetries}: it sends nothing once
   * its series has ended, however far it was in preparing. `chatFolder` is
   * where the agent that asked works: a list another Geniro of the user's gave
   * is no project here to take a folder from.
   */
  check(
    projectId: string | null,
    name: string,
    folder?: string,
    options: {
      press?: boolean;
      whileSilent?: boolean;
      chatFolder?: string;
    } = {},
  ): Promise<void> {
    const id = mcpServerId(projectId, name);
    const press = options.press === true;
    const found = this.checks.get(id);
    const running =
      found !== undefined && (!press || this.pressedChecks.has(id))
        ? found
        : undefined;
    if (running === undefined) {
      this.checkStarts.set(id, Date.now());
      if (press) {
        this.pressedChecks.add(id);
      }
    }
    const own = (): Promise<void> =>
      this.runCheck(projectId, name, folder, press, options);
    const next =
      running === undefined
        ? own()
        : running.then(async () => {
            if (await this.stillUnreached(projectId, name)) {
              await own();
            }
          }, own);
    const check: Promise<void> = next.finally(() => {
      if (press) {
        this.silentRetries.tell(id);
      }
      if (this.checks.get(id) === check) {
        this.checks.delete(id);
        this.checkStarts.delete(id);
        this.pressedChecks.delete(id);
        this.events.publish({
          scope: projectId ?? 'global',
          reason: 'changed',
        });
      }
    });
    this.checks.set(id, check);
    return check;
  }

  /** Whether a check of this server is under way. */
  checking(id: string): boolean {
    return this.checks.has(id);
  }

  /** When the check of this server under way began; undefined when none is. */
  checkingSince(id: string): number | undefined {
    return this.checkStarts.get(id);
  }

  /** Settles once a check of this server under way has ended; at once when none is. */
  async checkEnded(id: string): Promise<void> {
    await this.checks.get(id)?.catch(() => undefined);
  }

  private async runCheck(
    projectId: string | null,
    name: string,
    turnFolder: string | undefined,
    press: boolean,
    {
      whileSilent = false,
      chatFolder,
    }: { whileSilent?: boolean; chatFolder?: string },
  ): Promise<void> {
    const folder =
      turnFolder ??
      chatFolder ??
      (projectId === null
        ? homedir()
        : ((await this.projects.get(projectId)).folder ?? homedir()));
    const pressed = turnFolder === undefined && !whileSilent;
    let launch = await this.launch(projectId, name, folder, pressed);
    if (whileSilent && !this.silentRetries.running(launch.id)) {
      return;
    }
    let inventory = await this.reach(launch, press);
    const refused = this.refusedToken(launch);
    if (inventory === null && refused !== null) {
      this.oauth.markRejected(launch.id, refused);
      const renewed = await this.launch(projectId, name, folder, pressed).catch(
        () => null,
      );
      if (renewed !== null) {
        launch = renewed;
        inventory = await this.reach(launch, press);
        const again = this.refusedToken(launch);
        if (inventory === null && again !== null) {
          this.oauth.markRefused(launch.id, again);
        }
      }
    }
    if (inventory === null && this.pool.lastOutcome(launch.id)?.ok === false) {
      this.inventories.delete(launch.id);
    }
    this.keepOutcome(launch.id);
    await this.settleIfRefused(launch.id);
    await this.askSignInOfferIfRefused(launch.id);
  }

  /** One try of {@link SilentServerRetries}; true only while the last failure may still pass by itself. */
  private async tryAgain(id: string): Promise<boolean> {
    const { projectId, name } = mcpServerPlaceOf(id);
    const stored = await this.store.files(projectId).get(name);
    if (
      stored === null ||
      stored.value === null ||
      (await this.stateOf(projectId, stored, true)).status !== 'failed'
    ) {
      return false;
    }
    const attempt = (): Promise<void> =>
      this.check(projectId, name, undefined, { whileSilent: true }).catch(
        () => undefined,
      );
    if (stored.value.kind === 'command') {
      this.commandTries = this.commandTries.then(attempt);
      await this.commandTries;
    } else {
      await attempt();
    }
    return this.pool.failureMayPass(id) || this.oauth.renewalMayPass(id);
  }

  private async stillUnreached(
    projectId: string | null,
    name: string,
  ): Promise<boolean> {
    const stored = await this.store.files(projectId).get(name);
    return (
      stored !== null &&
      isUnreached(await this.stateOf(projectId, stored, true))
    );
  }

  /**
   * Connect and list what the server offers; null when it cannot be reached.
   * The lists and the inventory are kept by the pool's `keep`, so a connect a
   * press took over, which answers after the press's own, leaves neither.
   */
  private reach(
    launch: McpServerLaunch,
    fresh: boolean,
  ): Promise<McpServerInventory | null> {
    return this.pool
      .use(
        launch,
        async (client): Promise<OfferedLists> => {
          const offers = client.getServerCapabilities() ?? {};
          const [tools, prompts, resources] = await Promise.all([
            offers.tools ? allTools(client) : null,
            offers.prompts ? client.listPrompts() : null,
            offers.resources ? client.listResources() : null,
          ]);
          return {
            tools,
            prompts,
            resources,
            extensions: Object.keys(offers.extensions ?? {}),
          };
        },
        {
          listOnly: true,
          fresh,
          keep: (lists) => {
            this.rememberList(launch, 'tools', lists.tools ?? []);
            if (lists.prompts !== null) {
              this.rememberList(launch, 'prompts', lists.prompts);
            }
            if (lists.resources !== null) {
              this.rememberList(launch, 'resources', lists.resources);
            }
            this.rememberList(launch, 'extensions', lists.extensions);
            this.inventories.set(launch.id, {
              revision: launch.revision,
              inventory: inventoryOfLists(lists),
            });
          },
        },
      )
      .then(inventoryOfLists, () => null);
  }

  /** The OAuth token a launch sent when the server answered it with a 401, else null. */
  private refusedToken(launch: McpServerLaunch): string | null {
    const bearer = launch.remote?.headers.Authorization;
    if (
      bearer === undefined ||
      !bearer.startsWith('Bearer ') ||
      this.pool.lastOutcome(launch.id)?.unauthorized !== true
    ) {
      return null;
    }
    return bearer.slice('Bearer '.length);
  }

  /** The row fields this runtime owns. */
  rowFields(
    state: McpServerState,
    server: McpServerFile | null,
  ): Pick<
    McpRegistryServer,
    | 'status'
    | 'offered'
    | 'detail'
    | 'secretsMissing'
    | 'cliCopyOff'
    | 'toolCount'
    | 'promptCount'
    | 'resourceCount'
    | 'gatewayDrops'
    | 'lastCheckedAt'
    | 'signInProblem'
    | 'signInRefused'
    | 'retrying'
  > {
    return {
      status: state.status,
      offered: isOfferedStatus(state.status),
      detail: state.detail,
      secretsMissing: state.secretsMissing,
      cliCopyOff:
        (server?.movedFrom ?? []).some((from) => from.on !== true) &&
        switchesCliOff(state),
      toolCount: state.inventory?.tools ?? null,
      promptCount: state.inventory?.prompts ?? null,
      resourceCount: state.inventory?.resources ?? null,
      gatewayDrops: gatewayDropsOf(state.inventory?.extensions ?? []),
      lastCheckedAt: state.outcome?.at ?? null,
      signInProblem: state.signInProblem,
      signInRefused: state.signInRefused,
      retrying: state.retrying,
    };
  }

  /**
   * A server set to keys or none that answered 401: ask it whether it offers its own
   * sign-in, so its row offers Sign in instead of a key. True once asked.
   */
  private askSignInOfferIfRefused(id: string): Promise<boolean> {
    const outcome = this.pool.lastOutcome(id);
    if (outcome?.unauthorized !== true) {
      return Promise.resolve(false);
    }
    const asked = this.offerAsks.get(outcome) ?? this.askSignInOffer(id);
    this.offerAsks.set(outcome, asked);
    return asked;
  }

  private async askSignInOffer(id: string): Promise<boolean> {
    const { projectId, name } = mcpServerPlaceOf(id);
    const server = (await this.store.files(projectId).get(name))?.value;
    if (
      server?.kind !== 'remote' ||
      !MCP_SIGN_IN_OFFER_AUTHS.includes(server.auth)
    ) {
      return false;
    }
    await this.oauth.askSignInOffer(id, server.url ?? '');
    return true;
  }

  /** A server moved with an unknown sign-in that answered 401 is written as OAuth. */
  private settleIfRefused(id: string): Promise<void> {
    if (this.pool.lastOutcome(id)?.unauthorized !== true) {
      return Promise.resolve();
    }
    const running = this.settling.get(id);
    if (running !== undefined) {
      return running;
    }
    const { projectId, name } = mcpServerPlaceOf(id);
    const settle = this.oauth
      .settleAuth(projectId, name, 'oauth')
      .finally(() => this.settling.delete(id));
    this.settling.set(id, settle);
    return settle;
  }

  /** Stop using a server that is switched off; what is known of it stays. */
  disconnect(id: string): void {
    this.silentRetries.stop(id);
    this.pool.close(id);
  }

  /** Forget a removed server's clients and outcome. */
  forget(id: string): void {
    this.silentRetries.stop(id);
    this.pool.forget(id);
    this.oauth.forget(id);
    this.inventories.delete(id);
    this.launchRevisions.delete(id);
    this.lists.forget(id);
    this.bundles.delete(id);
  }

  private bundleOf(
    id: string,
    server: McpServerFile,
    fresh = false,
  ): Promise<StoredSecrets> {
    const names = secretNamesOf(server);
    if (
      names.env.length + names.headers.length === 0 &&
      server.auth !== 'oauth'
    ) {
      return Promise.resolve({ bundle: null, unreadable: false });
    }
    const cached = this.bundles.get(id);
    if (
      !fresh &&
      cached !== undefined &&
      Date.now() - cached.at < SECRETS_CACHE_MS
    ) {
      return cached.read;
    }
    const read = this.secrets.read(id).then(
      (bundle) => ({ bundle, unreadable: false }),
      () => ({ bundle: null, unreadable: true }),
    );
    this.bundles.set(id, { at: Date.now(), read });
    return read;
  }

  private state(
    status: McpServerStatus,
    detail: string | null,
    secretsMissing: string[],
    outcome: McpConnectionOutcome | null,
    inventory: McpServerInventory | null,
    remembered = false,
  ): McpServerState {
    return {
      status,
      detail,
      secretsMissing,
      outcome,
      inventory,
      remembered,
      signInOffered: false,
      signInProblem: null,
      signInRefused: null,
      retrying: false,
    };
  }

  /** The outcome of the pool's last connection, kept for the next launch; a failure the user was not told of is not. */
  private keepOutcome(id: string): void {
    const outcome = this.pool.lastOutcome(id);
    if (outcome !== undefined && !this.silentRetries.quiet(id)) {
      this.lists.rememberOutcome(id, outcome.definition, {
        ok: outcome.ok,
        unauthorized: outcome.unauthorized,
        at: outcome.at,
        ...(outcome.error === null ? {} : { reason: outcome.error }),
      });
    }
  }

  /**
   * The outcome an earlier launch kept, while this launch has not reached the
   * server and its file and keys are as this launch first read them.
   */
  private rememberedOutcome(
    id: string,
    definition: string,
    revision: string,
  ): McpConnectionOutcome | null {
    const first = this.launchRevisions.get(id);
    if (first === undefined) {
      this.launchRevisions.set(id, revision);
    } else if (first !== revision) {
      return null;
    }
    const known = this.lists.knownOutcome(id, definition);
    return known === null
      ? null
      : {
          revision,
          definition,
          ok: known.ok,
          at: known.at,
          error: known.reason ?? null,
          unauthorized: known.unauthorized,
          key: null,
        };
  }

  /** What the server offers: its last check under these keys, else the lists it gave last. */
  private inventoryOf(
    id: string,
    definition: string,
    revision: string,
    outcome: McpConnectionOutcome | null,
  ): McpServerInventory | null {
    if (outcome?.ok === false) {
      return null;
    }
    const checked = this.inventories.get(id);
    if (outcome !== null && checked?.revision === revision) {
      return checked.inventory;
    }
    const tools = this.lists.known(id, definition, 'tools');
    if (!Array.isArray(tools)) {
      return null;
    }
    return {
      tools: tools.length,
      prompts: lengthOf(this.lists.known(id, definition, 'prompts'), 'prompts'),
      resources: lengthOf(
        this.lists.known(id, definition, 'resources'),
        'resources',
      ),
      extensions: stringsOf(this.lists.known(id, definition, 'extensions')),
    };
  }
}

/** What one connection listed: null where the server offers none of that kind. */
interface OfferedLists {
  tools: Awaited<ReturnType<typeof allTools>> | null;
  prompts: Awaited<ReturnType<Client['listPrompts']>> | null;
  resources: Awaited<ReturnType<Client['listResources']>> | null;
  extensions: string[];
}

function inventoryOfLists(lists: OfferedLists): McpServerInventory {
  return {
    tools: lists.tools?.length ?? 0,
    prompts: lists.prompts?.prompts.length ?? 0,
    resources: lists.resources?.resources.length ?? 0,
    extensions: lists.extensions,
  };
}

/** How many entries a kept list result holds under `key`. */
function lengthOf(value: unknown, key: string): number {
  const list =
    typeof value === 'object' && value !== null
      ? (value as Record<string, unknown>)[key]
      : undefined;
  return Array.isArray(list) ? list.length : 0;
}

function stringsOf(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((entry): entry is string => typeof entry === 'string')
    : [];
}

function missingSecrets(
  server: McpServerFile,
  bundle: McpSecretBundle | null,
): string[] {
  const names = secretNamesOf(server);
  return [
    ...names.env.filter((key) => bundle?.secrets?.env?.[key] === undefined),
    ...names.headers.filter(
      (key) => bundle?.secrets?.headers?.[key] === undefined,
    ),
  ];
}

/** Every secret a server's Keychain item holds. */
function secretValuesOf(bundle: McpSecretBundle | null): string[] {
  return [
    ...Object.values(bundle?.secrets?.env ?? {}),
    ...Object.values(bundle?.secrets?.headers ?? {}),
    bundle?.tokens?.accessToken,
    bundle?.tokens?.refreshToken,
    bundle?.client?.clientSecret,
  ].filter((value) => value !== undefined);
}

/** The plain values of the file, their references filled, and the secret ones of the Keychain, merged; a secret a reference brought in joins `found`. */
function valuesOf(
  values: McpServerFile['env'],
  secrets: Record<string, string> | undefined,
  found: string[],
): Record<string, string> {
  const out: Record<string, string> = {};
  const env = buildChildEnv();
  for (const [key, value] of Object.entries(values ?? {})) {
    if (typeof value === 'string') {
      const filled = fillEnvReferences(value, env);
      for (const used of filled.used) {
        if (looksSecret(key, used)) {
          registerSecret(used, 'MCP server secret');
          found.push(used);
        }
      }
      out[key] = filled.value;
    } else if (secrets?.[key] !== undefined) {
      out[key] = secrets[key];
    }
  }
  return out;
}

/** The variables the file's plain values name and a child of the daemon would not have. */
function unsetVariablesOf(server: McpServerFile): string[] {
  const plain = [
    ...Object.values(server.env ?? {}),
    ...Object.values(server.headers ?? {}),
  ].filter(
    (value): value is string =>
      typeof value === 'string' && value.includes('${'),
  );
  if (plain.length === 0) {
    return [];
  }
  const env = buildChildEnv();
  return [
    ...new Set(plain.flatMap((value) => fillEnvReferences(value, env).unset)),
  ];
}

function variablesNotSet(names: readonly string[]): string {
  return `${names.join(', ')} ${names.length === 1 ? 'is' : 'are'} not set in Geniro’s environment — edit the server on your Mac`;
}

/** Changes with the file's text and its secret values; never holds a value itself. */
function revisionOf(
  id: string,
  stored: StoredMcpServer,
  bundle: McpSecretBundle | null,
): string {
  return createHash('sha256')
    .update(id)
    .update('\u0000')
    .update(stored.hash)
    .update('\u0000')
    .update(JSON.stringify(bundle?.secrets ?? {}))
    .digest('hex');
}

/** The launch key of a signed-in server: another token is another connection. */
function signedKey(revision: string, token: string): string {
  return `${revision}\u0000${createHash('sha256').update(token).digest('hex').slice(0, 16)}`;
}

/** Why a server set to keys answered 401, naming each key it was sent. */
function keysNotAccepted(server: string, keys: readonly string[]): string {
  if (keys.length === 0) {
    return 'The server asks for a sign-in';
  }
  if (keys.length === 1) {
    return `${server} did not accept the key in ${keys[0]}. Paste a new one.`;
  }
  const named = `${keys.slice(0, -1).join(', ')} and ${keys[keys.length - 1]}`;
  return `${server} did not accept the keys in ${named}. Paste new ones.`;
}
