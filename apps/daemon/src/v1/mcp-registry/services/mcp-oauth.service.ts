import { randomBytes, randomUUID } from 'node:crypto';

import {
  type AuthorizationServerMetadata,
  checkResourceAllowed,
  discoverAuthorizationServerMetadata,
  discoverOAuthProtectedResourceMetadata,
  discoverOAuthServerInfo,
  exchangeAuthorization,
  IssuerMismatchError,
  OAuthError,
  OAuthErrorCode,
  type OAuthTokens,
  refreshAuthorization,
  registerClient,
  startAuthorization,
  validateAuthorizationResponseIssuer,
} from '@modelcontextprotocol/client';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { BadRequestException } from '@packages/common';

import { RUNTIME_TOKEN, type RuntimeInfo } from '../../../auth/runtime';
import { environment } from '../../../environments';
import { SECRETS_NOUN } from '../../../utils/host-noun';
import { KeyedChain } from '../../agents/utils/keyed-chain';
import { redactSecrets } from '../../diagnostics/utils/redact';
import {
  MCP_SIGN_IN_OFFER_AUTHS,
  type McpOAuthClient,
  type McpOAuthTokens,
  type McpSecretBundle,
  type McpServerFile,
  type McpSignInRefusal,
  type McpSignInStart,
  type McpSignInState,
} from '../mcp-registry.types';
import { connectionProblem, mayPass } from '../utils/connection-problem';
import { maskOf, type TextMask } from '../utils/mask-server-secrets';
import { mcpServerFileText } from '../utils/mcp-server-file';
import { McpRegistryEventBus } from './mcp-registry-events.bus';
import { McpSecretsService } from './mcp-secrets.service';
import {
  mcpServerId,
  mcpServerScopeOf,
  McpServerStoreService,
} from './mcp-server-store.service';

/** Geniro's Client ID Metadata Document, served from the release host (`site/oauth/`). */
export const MCP_OAUTH_CIMD_URL =
  'https://geniro-io.github.io/geniro-app/oauth/client-metadata.json';
export const MCP_OAUTH_CALLBACK_PATH = '/v1/mcp/oauth/callback';

const SIGN_IN_TTL_MS = 10 * 60_000;
const CLIENT_METADATA_TIMEOUT_MS = 10_000;
/** OAuth error codes a provider sends back when it refused Geniro as a client. */
const CLIENT_REFUSALS: ReadonlySet<string> = new Set([
  'invalid_client',
  'unauthorized_client',
]);
const KEYCHAIN_SAVE_FAILED = `Geniro could not save the sign-in to ${SECRETS_NOUN}.`;
const SIGNED_OUT_DURING_SIGN_IN = 'You signed out before this sign-in finished';
const OTHER_ISSUER =
  'The sign-in came back from a different provider than the one Geniro opened';
const SIGN_IN_OFFER_TIMEOUT_MS = 5_000;
/** An access token this close to its end is refreshed before it is used. */
const REFRESH_MARGIN_MS = 60_000;
/** A sign-in that came from a Mac has nothing to renew itself with. */
const RAN_OUT = environment.windowless
  ? 'The sign-in ran out — your Mac renews it once Geniro is open there'
  : 'The sign-in expired — sign in again';
const OFFLINE_ACCESS = 'offline_access';

interface PendingSignIn {
  signInId: string;
  projectId: string | null;
  name: string;
  id: string;
  codeVerifier: string;
  client: McpOAuthClient;
  issuer: string;
  metadata: AuthorizationServerMetadata | undefined;
  resource: string;
  expiresAt: number;
  /** The server's sign-in epoch when the sign-in began; a later one means it was signed out since. */
  epoch: number;
}

/** A sign-in that failed, as its server's status keeps saying until it is settled. */
interface FailedSignIn {
  detail: string;
  problem: McpSignInState['problem'];
  /** The address it was tried for: a server moved since owes it nothing. */
  resource: string;
  at: number;
}

/** Why a server's sign-in cannot be used; `final` when only a new sign-in helps. */
export interface SignInProblem {
  final: boolean;
  detail: string;
  /** The kind of failed last sign-in the detail tells of; null when it tells of none. */
  problem: McpSignInState['problem'];
}

interface SignInRecord {
  state: McpSignInState['state'];
  error: string | null;
  problem: McpSignInState['problem'];
  expiresAt: number;
}

/** A refresh that failed for the access token it tried to replace. */
interface RefreshFailure {
  accessToken: string;
  error: string;
  at: number;
  /** The grant or the client was refused: only a new sign-in helps. */
  final: boolean;
  /** What the row says, in place of the usual words. */
  detail?: string;
  /** The provider could not be reached, which may pass by itself. */
  mayPass?: boolean;
}

/** What a finished callback tells the page and the caller. */
export interface McpSignInCompletion {
  ok: boolean;
  /** The browser page's text: plain words, never an error's own text. */
  message: string;
  server: { projectId: string | null; name: string } | null;
}

/**
 * Geniro's own OAuth sign-in to a remote registry server: discovery (RFC 9728,
 * then RFC 8414), PKCE S256, the client found in that order — Geniro's
 * metadata document where the server takes one and the document answers,
 * dynamic registration, or a client id the user entered — and the tokens, bound to
 * the server URL, kept
 * only in the server's Keychain item. Credentials go only to the endpoints
 * the server's own metadata names, never across a redirect.
 */
@Injectable()
export class McpOAuthService {
  private readonly logger = new Logger(McpOAuthService.name);
  private readonly pending = new Map<string, PendingSignIn>();
  private readonly signIns = new Map<string, SignInRecord>();
  private readonly refreshFailures = new Map<string, RefreshFailure>();
  private readonly rejected = new Map<string, string>();
  /** Why a server's last sign-in failed, until one succeeds or its client changes. */
  private readonly failedSignIns = new Map<string, FailedSignIn>();
  /** What the last press that read through a server was refused for, until a read works or its sign-in changes. */
  private readonly signInRefusals = new Map<string, McpSignInRefusal>();
  /** The renewals under way, each with whoever waits on it: a press by its signal, anyone else as null. */
  private readonly refreshing = new Map<
    string,
    { renewal: Promise<string>; askers: (AbortSignal | null)[] }
  >();
  /** Raised each time a server's sign-in is ended or replaced by hand: a sign-in begun under an older one stores nothing. */
  private readonly epochs = new Map<string, number>();
  /** The last Keychain change queued per server, so each re-reads what the one before wrote. */
  private readonly keychainTurns = new KeyedChain();
  /** Whether a server set to keys or none publishes an OAuth sign-in, as its last check found. */
  private readonly offers = new Map<
    string,
    { url: string; offered: boolean }
  >();
  private readonly asking = new Map<
    string,
    { url: string; offered: Promise<boolean> }
  >();

  constructor(
    private readonly store: McpServerStoreService,
    private readonly secrets: McpSecretsService,
    private readonly events: McpRegistryEventBus,
    @Inject(RUNTIME_TOKEN) private readonly runtime: RuntimeInfo,
  ) {}

  /** The return address for this launch's port, or null before it listens. */
  redirectUriIfReady(): string | null {
    return this.runtime.port === null
      ? null
      : `http://127.0.0.1:${this.runtime.port}${MCP_OAUTH_CALLBACK_PATH}`;
  }

  /** The return address for this launch's port. */
  redirectUri(): string {
    const uri = this.redirectUriIfReady();
    if (uri === null) {
      throw new BadRequestException(
        'MCP_SIGN_IN_NOT_READY',
        'Geniro is still starting — try again in a moment',
      );
    }
    return uri;
  }

  async start(projectId: string | null, name: string): Promise<McpSignInStart> {
    this.sweep();
    const server = await this.signableServer(projectId, name);
    const id = mcpServerId(projectId, name);
    const redirectUri = this.redirectUri();
    const url = server.url ?? '';
    const info = await discoverOAuthServerInfo(url).catch((error: unknown) => {
      throw new BadRequestException(
        'MCP_SIGN_IN_DISCOVERY_FAILED',
        `Could not find how ${name} signs in: ${errorText(error)}`,
      );
    });
    const metadata = info.authorizationServerMetadata;
    const issuer = metadata?.issuer ?? info.authorizationServerUrl;
    const resource = resourceOf(url, info.resourceMetadata?.resource);
    const scope = withOfflineAccess(
      server.oauth?.scopes?.join(' ') ||
        info.resourceMetadata?.scopes_supported?.join(' ') ||
        undefined,
      metadata,
    );
    const bundle = await this.dropTokensNotFor(
      id,
      url,
      (await this.secrets.read(id)) ?? {},
    );
    const found = await this.clientFor(
      bundle.client,
      issuer,
      metadata,
      redirectUri,
      scope,
    );
    if ('required' in found) {
      return {
        signInId: null,
        authorizeUrl: null,
        redirectUri,
        clientRequired: found.required,
      };
    }
    const state = randomBytes(32).toString('base64url');
    const { authorizationUrl, codeVerifier } = await startAuthorization(
      issuer,
      {
        metadata,
        clientInformation: clientInformationOf(found.client),
        redirectUrl: redirectUri,
        scope,
        state,
        resource,
      },
    ).catch((error: unknown) => {
      throw new BadRequestException(
        'MCP_SIGN_IN_FAILED',
        `${name} cannot be signed in to: ${errorText(error)}`,
      );
    });
    const signInId = randomUUID();
    const expiresAt = Date.now() + SIGN_IN_TTL_MS;
    this.pending.set(state, {
      signInId,
      projectId,
      name,
      id,
      codeVerifier,
      client: found.client,
      issuer,
      metadata,
      resource,
      expiresAt,
      epoch: this.epochOf(id),
    });
    this.signIns.set(signInId, {
      state: 'waiting',
      error: null,
      problem: null,
      expiresAt,
    });
    return {
      signInId,
      authorizeUrl: authorizationUrl.toString(),
      redirectUri,
      clientRequired: null,
    };
  }

  status(signInId: string): McpSignInState {
    this.sweep();
    const record = this.signIns.get(signInId);
    if (record === undefined) {
      return { signInId, state: 'expired', error: null, problem: null };
    }
    return {
      signInId,
      state: record.state,
      error: record.error,
      problem: record.problem,
    };
  }

  /**
   * The browser's return. The state is spent on first sight, so a reused or
   * unknown one is refused.
   */
  async complete(query: {
    state?: string;
    code?: string;
    error?: string;
    error_description?: string;
    iss?: string;
  }): Promise<McpSignInCompletion> {
    this.sweep();
    const pending =
      query.state === undefined ? undefined : this.pending.get(query.state);
    if (pending === undefined || query.state === undefined) {
      return {
        ok: false,
        message:
          'This sign-in link has expired or was already used. Start the sign-in again in Geniro.',
        server: null,
      };
    }
    this.pending.delete(query.state);
    const server = { projectId: pending.projectId, name: pending.name };
    const fail = (
      page: string,
      detail: string,
      problem: McpSignInState['problem'],
    ): McpSignInCompletion => {
      this.finish(pending.signInId, 'failed', detail, problem);
      return { ok: false, message: page, server };
    };
    const signedOut = (): McpSignInCompletion =>
      fail(
        `You signed out of ${pending.name} before this sign-in finished. Sign in again in Geniro if you meant to.`,
        SIGNED_OUT_DURING_SIGN_IN,
        null,
      );
    if (pending.epoch !== this.epochOf(pending.id)) {
      return signedOut();
    }
    if (!fromExpectedIssuer(query.iss, pending.metadata)) {
      // RFC 9207: an answer from another authorization server is never
      // exchanged, and nothing it wrote is shown.
      this.recordFailedSignIn(pending, OTHER_ISSUER, null);
      return fail(
        `The sign-in to ${pending.name} came back from a different provider than the one Geniro opened, so it was stopped. Try again in Geniro.`,
        OTHER_ISSUER,
        null,
      );
    }
    const mask = maskOf([
      query.code,
      query.state,
      pending.codeVerifier,
      pending.client.clientSecret,
    ]);
    if (query.error !== undefined || query.code === undefined) {
      const detail = mask(
        `The sign-in was not finished: ${query.error_description ?? query.error ?? 'no code came back'}`,
      );
      const problem =
        query.error !== undefined && CLIENT_REFUSALS.has(query.error)
          ? 'client'
          : null;
      this.recordFailedSignIn(pending, detail, problem);
      return fail(
        `The sign-in to ${pending.name} was not finished. Return to Geniro to see why and try again.`,
        detail,
        problem,
      );
    }
    let tokens: OAuthTokens;
    try {
      tokens = await exchangeAuthorization(pending.issuer, {
        metadata: pending.metadata,
        clientInformation: clientInformationOf(pending.client),
        authorizationCode: query.code,
        ...(query.iss === undefined ? {} : { iss: query.iss }),
        codeVerifier: pending.codeVerifier,
        redirectUri: pending.client.redirectUri,
        resource: pending.resource,
        fetchFn: fetchWithoutRedirects,
      });
    } catch (error) {
      const problem = refusedTheClient(error) ? 'client' : null;
      this.recordFailedSignIn(
        pending,
        refusedSignInDetail(error, mask),
        problem,
      );
      return fail(
        `${pending.name} did not accept the sign-in. Return to Geniro to see why and try again.`,
        `The server refused the sign-in: ${errorText(error, mask)}`,
        problem,
      );
    }
    const signedIn = tokensOf(tokens, pending.resource);
    const unsaved = maskOf([
      signedIn.accessToken,
      signedIn.refreshToken,
      pending.client.clientSecret,
    ]);
    let stored: boolean;
    try {
      stored = await this.keychainTurns.run(pending.id, async () => {
        if (pending.epoch !== this.epochOf(pending.id)) {
          return false;
        }
        const bundle = (await this.secrets.read(pending.id)) ?? {};
        await this.putBundle(pending.id, {
          ...bundle,
          client: pending.client,
          tokens: signedIn,
        });
        return true;
      });
    } catch (error) {
      this.logger.warn(
        `could not save the sign-in of MCP server ${pending.id}: ${errorText(error, unsaved)}`,
      );
      this.recordFailedSignIn(pending, KEYCHAIN_SAVE_FAILED, 'keychain');
      return fail(
        `${KEYCHAIN_SAVE_FAILED} Return to Geniro and sign in again.`,
        KEYCHAIN_SAVE_FAILED,
        'keychain',
      );
    }
    if (!stored) {
      await this.revokeQuietly(pending.id, signedIn, pending.client);
      return signedOut();
    }
    this.refreshFailures.delete(pending.id);
    this.rejected.delete(pending.id);
    this.failedSignIns.delete(pending.id);
    this.signInRefusals.delete(pending.id);
    try {
      await this.settleAuth(pending.projectId, pending.name, 'oauth', [
        'unknown',
        ...MCP_SIGN_IN_OFFER_AUTHS,
      ]);
    } catch (error) {
      return fail(
        'Geniro could not finish the sign-in. Return to Geniro and sign in again.',
        `The sign-in could not be saved: ${errorText(error, unsaved)}`,
        null,
      );
    }
    this.finish(pending.signInId, 'done', null, null);
    this.events.publish({
      scope: pending.projectId ?? 'global',
      reason: 'changed',
    });
    return {
      ok: true,
      message: `Signed in to ${pending.name}. You can return to Geniro.`,
      server,
    };
  }

  /**
   * Revoke where the server offers it, then forget the tokens and the client
   * Geniro registered; a client id the user entered by hand is kept.
   */
  async signOut(projectId: string | null, name: string): Promise<void> {
    const id = mcpServerId(projectId, name);
    await this.store.files(projectId).getOrThrow(name);
    this.endSignIn(id);
    const bundle = await this.keychainTurns.run(id, async () => {
      const stored = await this.secrets.read(id);
      const { tokens: _t, client, ...rest } = stored ?? {};
      await this.putBundle(
        id,
        client?.via === 'manual' ? { ...rest, client } : rest,
      );
      return stored;
    });
    if (bundle?.tokens !== undefined && bundle.client !== undefined) {
      await this.revokeQuietly(id, bundle.tokens, bundle.client);
    }
    this.refreshFailures.delete(id);
    this.rejected.delete(id);
    this.failedSignIns.delete(id);
    this.signInRefusals.delete(id);
    this.events.publish({ scope: projectId ?? 'global', reason: 'changed' });
  }

  /**
   * Revoke and forget a sign-in issued for an address the server no longer
   * has, so a changed URL keeps no tokens meant for another server.
   */
  async dropStaleTokens(projectId: string | null, name: string): Promise<void> {
    const id = mcpServerId(projectId, name);
    const url = (await this.store.files(projectId).get(name))?.value?.url;
    await this.dropTokensNotFor(id, url, (await this.secrets.read(id)) ?? {});
    const failed = this.failedSignIns.get(id);
    if (failed !== undefined && !sameResource(failed.resource, url)) {
      this.failedSignIns.delete(id);
    }
  }

  /** A client the user registered by hand with the server's provider. */
  async setManualClient(
    projectId: string | null,
    name: string,
    clientId: string,
    clientSecret: string | null,
  ): Promise<void> {
    await this.signableServer(projectId, name);
    const id = mcpServerId(projectId, name);
    this.endSignIn(id);
    await this.keychainTurns.run(id, async () => {
      const bundle = (await this.secrets.read(id)) ?? {};
      const { tokens: _t, ...rest } = bundle;
      await this.putBundle(id, {
        ...rest,
        client: {
          via: 'manual',
          clientId,
          ...(clientSecret === null ? {} : { clientSecret }),
          redirectUri: this.redirectUri(),
          issuer: null,
        },
      });
    });
    this.failedSignIns.delete(id);
    this.signInRefusals.delete(id);
    this.events.publish({ scope: projectId ?? 'global', reason: 'changed' });
  }

  signInRefusal(id: string): McpSignInRefusal | null {
    return this.signInRefusals.get(id) ?? null;
  }

  noteSignInRefusal(id: string, refusal: McpSignInRefusal | null): void {
    if (this.signInRefusal(id) === refusal) {
      return;
    }
    if (refusal === null) {
      this.signInRefusals.delete(id);
    } else {
      this.signInRefusals.set(id, refusal);
    }
    this.events.publish({ scope: mcpServerScopeOf(id), reason: 'checked' });
  }

  /**
   * Why this server's sign-in cannot be used now, or null when it can. A failed
   * last sign-in for the server's current address says why, once the tokens it
   * holds, if any, stopped working before it; a newer cause tells its own story.
   */
  signInProblem(
    id: string,
    server: McpServerFile,
    bundle: McpSecretBundle | null,
  ): SignInProblem | null {
    const problem = this.usableSignInProblem(id, server, bundle);
    const failed = this.failedSignIns.get(id);
    if (
      failed !== undefined &&
      problem?.final === true &&
      problem.since < failed.at &&
      sameResource(failed.resource, server.url)
    ) {
      return { final: true, detail: failed.detail, problem: failed.problem };
    }
    return problem === null
      ? null
      : { final: problem.final, detail: problem.detail, problem: null };
  }

  /** Why the held tokens cannot be used, and since when. */
  private usableSignInProblem(
    id: string,
    server: McpServerFile,
    bundle: McpSecretBundle | null,
  ): { final: boolean; detail: string; since: number } | null {
    const tokens = bundle?.tokens;
    if (tokens === undefined) {
      return { final: true, detail: 'Not signed in', since: 0 };
    }
    if (!sameResource(tokens.resource, server.url)) {
      return {
        final: true,
        detail: 'Its address changed since you signed in — sign in again',
        since: 0,
      };
    }
    const failure = this.refreshFailures.get(id);
    if (failure !== undefined && failure.accessToken === tokens.accessToken) {
      return {
        final: failure.final,
        detail:
          failure.detail ??
          (failure.final
            ? 'The sign-in expired — sign in again'
            : `The sign-in could not be renewed: ${failure.error}`),
        since: failure.at,
      };
    }
    if (
      tokens.refreshToken === undefined &&
      tokens.expiresAt !== undefined &&
      tokens.expiresAt <= Date.now()
    ) {
      return {
        final: true,
        detail: RAN_OUT,
        since: tokens.expiresAt,
      };
    }
    return null;
  }

  /**
   * The access token to send, renewed first when it is about to end or the
   * server refused it. Throws when it cannot be had. A renewal asks nobody once
   * every press that waits on it is over (`signal`).
   */
  async accessToken(
    id: string,
    server: McpServerFile,
    bundle: McpSecretBundle | null,
    {
      signal,
      aheadMs = REFRESH_MARGIN_MS,
    }: { signal?: AbortSignal; aheadMs?: number } = {},
  ): Promise<string> {
    const problem = this.signInProblem(id, server, bundle);
    const tokens = bundle?.tokens;
    if (tokens === undefined || (problem !== null && problem.final)) {
      throw new BadRequestException(
        'MCP_SERVER_NOT_SIGNED_IN',
        problem?.detail ?? 'Not signed in',
      );
    }
    if (problem === null && !this.renewalDue(id, tokens, aheadMs)) {
      return tokens.accessToken;
    }
    if (tokens.refreshToken === undefined || bundle?.client === undefined) {
      this.refreshFailures.set(id, {
        accessToken: tokens.accessToken,
        error: 'no refresh token',
        final: true,
        at: Date.now(),
        detail: RAN_OUT,
      });
      throw new BadRequestException('MCP_SERVER_NOT_SIGNED_IN', RAN_OUT);
    }
    const running = this.refreshing.get(id);
    if (running !== undefined) {
      running.askers.push(signal ?? null);
      return running.renewal;
    }
    const askers = [signal ?? null];
    const stillWanted = (): boolean =>
      askers.some((asker) => asker?.aborted !== true);
    const renewal = this.refresh(
      id,
      bundle,
      tokens,
      aheadMs,
      stillWanted,
    ).finally(() => this.refreshing.delete(id));
    this.refreshing.set(id, { renewal, askers });
    return renewal;
  }

  /** Whether the last renewal failed in a way that may pass by itself. */
  renewalMayPass(id: string): boolean {
    return this.refreshFailures.get(id)?.mayPass === true;
  }

  /** The server answered 401 to this token: renew it before the next use. */
  markRejected(id: string, accessToken: string): void {
    this.rejected.set(id, accessToken);
  }

  /** The server refused even a renewed token: only a new sign-in helps. */
  markRefused(id: string, accessToken: string): void {
    this.refreshFailures.set(id, {
      accessToken,
      error: 'refused',
      final: true,
      at: Date.now(),
      detail: 'The server no longer accepts this sign-in — sign in again',
    });
    this.events.publish({ scope: mcpServerScopeOf(id), reason: 'changed' });
  }

  /** Stop a sign-in that has not come back yet: a late return to its page is refused. */
  cancel(signInId: string): void {
    for (const [state, pending] of this.pending) {
      if (pending.signInId === signInId) {
        this.pending.delete(state);
      }
    }
    const record = this.signIns.get(signInId);
    if (record !== undefined && record.state === 'waiting') {
      this.signIns.set(signInId, { ...record, state: 'expired' });
    }
  }

  /** Forget a removed server's sign-in state kept in memory. */
  forget(id: string): void {
    this.endSignIn(id);
    this.refreshFailures.delete(id);
    this.rejected.delete(id);
    this.offers.delete(id);
    this.failedSignIns.delete(id);
    this.signInRefusals.delete(id);
  }

  /**
   * Whether the server at `url` publishes an OAuth sign-in, as the last
   * {@link askSignInOffer} found; false until one asked. Reads no network.
   */
  signInOffered(id: string, url: string): boolean {
    const known = this.offers.get(id);
    return known?.url === url && known.offered;
  }

  /**
   * Ask the server whether its protected-resource metadata names an
   * authorization server, and keep the answer for {@link signInOffered}. Only
   * a check, a turn's call or a Sign in press asks; an unreachable answer is no.
   */
  askSignInOffer(id: string, url: string): Promise<boolean> {
    const running = this.asking.get(id);
    if (running?.url === url) {
      return running.offered;
    }
    const offered = this.probeSignInOffer(id, url).finally(() => {
      if (this.asking.get(id)?.offered === offered) {
        this.asking.delete(id);
      }
    });
    this.asking.set(id, { url, offered });
    return offered;
  }

  private async probeSignInOffer(id: string, url: string): Promise<boolean> {
    const offered = await discoverOAuthProtectedResourceMetadata(
      url,
      undefined,
      (input, init) =>
        fetchWithoutRedirects(input, {
          ...init,
          signal: AbortSignal.timeout(SIGN_IN_OFFER_TIMEOUT_MS),
        }),
    ).then(
      (metadata) => (metadata.authorization_servers?.length ?? 0) > 0,
      () => false,
    );
    this.offers.set(id, { url, offered });
    return offered;
  }

  /**
   * Write what a connection or a sign-in learned of a server moved with an
   * unknown sign-in — or, after a finished sign-in, of one set to keys or none
   * (`from`). The approval stays: Geniro made the change, not a hand.
   */
  async settleAuth(
    projectId: string | null,
    name: string,
    auth: 'oauth' | 'none',
    from: readonly McpServerFile['auth'][] = ['unknown'],
  ): Promise<void> {
    const files = this.store.files(projectId);
    const stored = await files.get(name);
    const server = stored?.value;
    if (
      stored === null ||
      server === null ||
      server === undefined ||
      !from.includes(server.auth)
    ) {
      return;
    }
    await files.update(name, stored.hash, (text) =>
      mcpServerFileText({ ...server, auth }, text),
    );
  }

  /** Refused by the server, or about to end. */
  private renewalDue(
    id: string,
    tokens: McpOAuthTokens,
    aheadMs: number,
  ): boolean {
    return (
      this.rejected.get(id) === tokens.accessToken ||
      (tokens.expiresAt !== undefined &&
        tokens.expiresAt - aheadMs <= Date.now())
    );
  }

  /**
   * The caller may hold a bundle read before another renewal finished: the
   * Keychain then holds a newer token, and the refresh token the caller holds
   * was spent where the server rotates them.
   */
  private async refresh(
    id: string,
    held: McpSecretBundle,
    heldTokens: McpOAuthTokens,
    aheadMs: number,
    stillWanted: () => boolean,
  ): Promise<string> {
    const stored = await this.secrets.read(id).catch(() => undefined);
    if (
      stored !== undefined &&
      (stored?.tokens === undefined ||
        stored.tokens.resource !== heldTokens.resource)
    ) {
      throw new BadRequestException(
        'MCP_SERVER_NOT_SIGNED_IN',
        'Not signed in',
      );
    }
    const bundle = stored ?? held;
    const tokens = bundle.tokens ?? heldTokens;
    if (
      tokens.accessToken !== heldTokens.accessToken &&
      !this.renewalDue(id, tokens, aheadMs)
    ) {
      return tokens.accessToken;
    }
    const failed = this.refreshFailures.get(id);
    if (
      tokens.refreshToken === undefined ||
      bundle.client === undefined ||
      (failed?.final === true && failed.accessToken === tokens.accessToken)
    ) {
      throw new BadRequestException(
        'MCP_SERVER_NOT_SIGNED_IN',
        'The sign-in expired — sign in again',
      );
    }
    const unwanted = new DOMException(
      'nobody waits for this renewal',
      'AbortError',
    );
    if (!stillWanted()) {
      throw unwanted;
    }
    const client = bundle.client;
    let renewed: McpOAuthTokens;
    let kept: McpOAuthTokens | null;
    try {
      const issuer = client.issuer ?? new URL(tokens.resource).origin;
      const metadata = await discoverAuthorizationServerMetadata(issuer);
      if (!stillWanted()) {
        throw unwanted;
      }
      const next = await refreshAuthorization(metadata?.issuer ?? issuer, {
        metadata,
        clientInformation: clientInformationOf(client),
        refreshToken: tokens.refreshToken,
        resource: tokens.resource,
        fetchFn: fetchWithoutRedirects,
      });
      renewed = tokensOf(next, tokens.resource, tokens.refreshToken);
      kept = await this.keepRenewal(id, bundle, tokens.accessToken, renewed);
    } catch (error) {
      if (error === unwanted) {
        throw error;
      }
      const final = oauthErrorIs(
        error,
        OAuthErrorCode.InvalidGrant,
        OAuthErrorCode.InvalidClient,
        OAuthErrorCode.UnauthorizedClient,
      );
      const mask = maskOf([
        tokens.accessToken,
        tokens.refreshToken,
        client.clientSecret,
      ]);
      this.refreshFailures.set(id, {
        accessToken: tokens.accessToken,
        error: errorText(error, mask),
        final,
        at: Date.now(),
        mayPass: !final && mayPass(connectionProblem(error), true),
      });
      this.events.publish({ scope: mcpServerScopeOf(id), reason: 'changed' });
      throw new BadRequestException(
        final ? 'MCP_SERVER_NOT_SIGNED_IN' : 'MCP_SIGN_IN_REFRESH_FAILED',
        final
          ? 'The sign-in expired — sign in again'
          : `The sign-in could not be renewed: ${errorText(error, mask)}`,
      );
    }
    if (kept === renewed) {
      this.refreshFailures.delete(id);
      this.rejected.delete(id);
      this.events.publish({ scope: mcpServerScopeOf(id), reason: 'changed' });
      return renewed.accessToken;
    }
    await this.revokeQuietly(id, renewed, client);
    if (kept === null || kept.resource !== tokens.resource) {
      throw new BadRequestException(
        'MCP_SERVER_NOT_SIGNED_IN',
        'Not signed in',
      );
    }
    return kept.accessToken;
  }

  /**
   * Store a renewal unless the tokens it renewed were signed out or replaced
   * while it was asked for; returns what the Keychain then holds, null for none.
   */
  private keepRenewal(
    id: string,
    bundle: McpSecretBundle,
    renewedFrom: string,
    renewed: McpOAuthTokens,
  ): Promise<McpOAuthTokens | null> {
    return this.keychainTurns.run(id, async () => {
      const latest = await this.secrets.read(id).catch(() => undefined);
      if (latest !== undefined && latest?.tokens?.accessToken !== renewedFrom) {
        return latest?.tokens ?? null;
      }
      await this.putBundle(id, { ...(latest ?? bundle), tokens: renewed });
      return renewed;
    });
  }

  /** The bundle without tokens issued for another address, revoked first where the server offers it. */
  private async dropTokensNotFor(
    id: string,
    url: string | undefined,
    bundle: McpSecretBundle,
  ): Promise<McpSecretBundle> {
    const { tokens, ...rest } = bundle;
    if (tokens === undefined || sameResource(tokens.resource, url)) {
      return bundle;
    }
    this.endSignIn(id);
    if (bundle.client !== undefined) {
      await this.revokeQuietly(id, tokens, bundle.client);
    }
    await this.keychainTurns.run(id, () => this.putBundle(id, rest));
    this.refreshFailures.delete(id);
    this.rejected.delete(id);
    this.failedSignIns.delete(id);
    this.signInRefusals.delete(id);
    return rest;
  }

  /**
   * The client to sign in with: a stored one issued by this authorization
   * server for this return address (a client id entered by hand and not yet
   * used is bound to the first server it signs in to; the metadata document is
   * chosen again each time), else a registration, else Geniro's metadata
   * document once it is seen to answer, else the reason a client id must be
   * entered by hand. A client and its secret never go to another server.
   */
  private async clientFor(
    stored: McpOAuthClient | undefined,
    issuer: string,
    metadata: AuthorizationServerMetadata | undefined,
    redirectUri: string,
    scope: string | undefined,
  ): Promise<{ client: McpOAuthClient } | { required: string }> {
    if (
      stored !== undefined &&
      stored.via !== 'cimd' &&
      stored.redirectUri === redirectUri
    ) {
      if (
        stored.issuer === issuer &&
        (stored.via !== 'dcr' || stored.scope === scope)
      ) {
        return { client: stored };
      }
      if (stored.via === 'manual' && stored.issuer === null) {
        return { client: { ...stored, issuer } };
      }
    }
    if (
      metadata?.client_id_metadata_document_supported === true &&
      (await this.clientMetadataAnswers())
    ) {
      return {
        client: {
          via: 'cimd',
          clientId: MCP_OAUTH_CIMD_URL,
          redirectUri,
          issuer,
        },
      };
    }
    let refused: string | null = null;
    if (metadata?.registration_endpoint !== undefined) {
      try {
        return {
          client: await this.register(issuer, metadata, redirectUri, scope),
        };
      } catch (error) {
        refused = errorText(error);
      }
    }
    return {
      required:
        refused === null
          ? 'This server does not register apps by itself. Register Geniro with its provider, then paste the client ID it gives you.'
          : `The server refused to register Geniro (${refused}). Register it with the provider, then paste the client ID it gives you.`,
    };
  }

  /**
   * Whether Geniro's metadata document is served as published, so an
   * authorization server that fetches it finds it. Anonymous, no redirect.
   */
  private async clientMetadataAnswers(): Promise<boolean> {
    try {
      const response = await fetch(MCP_OAUTH_CIMD_URL, {
        redirect: 'error',
        signal: AbortSignal.timeout(CLIENT_METADATA_TIMEOUT_MS),
      });
      if (!response.ok) {
        await response.body?.cancel();
        this.logger.warn(
          `the client metadata document answered HTTP ${response.status}`,
        );
        return false;
      }
      const document = (await response.json()) as { client_id?: unknown };
      return document.client_id === MCP_OAUTH_CIMD_URL;
    } catch (error) {
      this.logger.warn(
        `the client metadata document could not be read: ${errorText(error)}`,
      );
      return false;
    }
  }

  private async register(
    issuer: string,
    metadata: AuthorizationServerMetadata,
    redirectUri: string,
    scope: string | undefined,
  ): Promise<McpOAuthClient> {
    const registered = await registerClient(issuer, {
      metadata,
      clientMetadata: {
        client_name: 'Geniro',
        client_uri: 'https://github.com/geniro-io/geniro-app',
        application_type: 'native',
        redirect_uris: [redirectUri],
        grant_types: ['authorization_code', 'refresh_token'],
        response_types: ['code'],
        token_endpoint_auth_method: 'none',
      },
      scope,
      fetchFn: fetchWithoutRedirects,
    });
    return {
      via: 'dcr',
      clientId: registered.client_id,
      ...(registered.client_secret === undefined
        ? {}
        : { clientSecret: registered.client_secret }),
      redirectUri,
      issuer,
      ...(scope === undefined ? {} : { scope }),
    };
  }
  private async revoke(
    tokens: McpOAuthTokens,
    client: McpOAuthClient,
  ): Promise<void> {
    const issuer = client.issuer ?? new URL(tokens.resource).origin;
    const metadata = await discoverAuthorizationServerMetadata(issuer);
    const endpoint =
      metadata !== undefined &&
      'revocation_endpoint' in metadata &&
      typeof metadata.revocation_endpoint === 'string'
        ? metadata.revocation_endpoint
        : undefined;
    if (endpoint === undefined) {
      return;
    }
    const body = new URLSearchParams({
      token: tokens.refreshToken ?? tokens.accessToken,
      token_type_hint:
        tokens.refreshToken === undefined ? 'access_token' : 'refresh_token',
      client_id: client.clientId,
    });
    if (client.clientSecret !== undefined) {
      body.set('client_secret', client.clientSecret);
    }
    await fetchWithoutRedirects(endpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body,
    });
  }

  private async signableServer(
    projectId: string | null,
    name: string,
  ): Promise<McpServerFile> {
    const stored = await this.store.files(projectId).getOrThrow(name);
    const server = stored.value;
    if (server === null) {
      throw new BadRequestException(
        'MCP_SERVER_INVALID',
        stored.error ?? 'invalid',
      );
    }
    if (stored.state !== 'approved') {
      throw new BadRequestException(
        'MCP_SERVER_NOT_APPROVED',
        `Review ${name} before signing in to it`,
      );
    }
    if (
      server.kind !== 'remote' ||
      (server.auth !== 'oauth' &&
        server.auth !== 'unknown' &&
        !(
          MCP_SIGN_IN_OFFER_AUTHS.includes(server.auth) &&
          (await this.askSignInOffer(
            mcpServerId(projectId, name),
            server.url ?? '',
          ))
        ))
    ) {
      throw new BadRequestException(
        'MCP_SIGN_IN_UNSUPPORTED',
        `${name} does not sign in with OAuth`,
      );
    }
    return server;
  }

  /** Keep why a sign-in failed on its server, and have the list read again. */
  private recordFailedSignIn(
    pending: PendingSignIn,
    detail: string,
    problem: McpSignInState['problem'],
  ): void {
    this.failedSignIns.set(pending.id, {
      detail,
      problem,
      resource: pending.resource,
      at: Date.now(),
    });
    this.events.publish({
      scope: pending.projectId ?? 'global',
      reason: 'changed',
    });
  }

  private async revokeQuietly(
    id: string,
    tokens: McpOAuthTokens,
    client: McpOAuthClient,
  ): Promise<void> {
    await this.revoke(tokens, client).catch((error: unknown) =>
      this.logger.warn(
        `could not revoke a sign-in of MCP server ${id}: ${errorText(
          error,
          maskOf([
            tokens.accessToken,
            tokens.refreshToken,
            client.clientSecret,
          ]),
        )}`,
      ),
    );
  }

  private epochOf(id: string): number {
    return this.epochs.get(id) ?? 0;
  }

  private endSignIn(id: string): void {
    this.epochs.set(id, this.epochOf(id) + 1);
  }

  private putBundle(id: string, bundle: McpSecretBundle): Promise<void> {
    return this.secrets.write(id, bundle);
  }

  private finish(
    signInId: string,
    state: 'done' | 'failed',
    error: string | null,
    problem: McpSignInState['problem'],
  ): void {
    this.signIns.set(signInId, {
      state,
      error,
      problem,
      expiresAt: Date.now() + SIGN_IN_TTL_MS,
    });
  }

  private sweep(): void {
    const now = Date.now();
    for (const [state, pending] of this.pending) {
      if (pending.expiresAt <= now) {
        this.pending.delete(state);
        this.signIns.set(pending.signInId, {
          state: 'expired',
          error: null,
          problem: null,
          expiresAt: now + SIGN_IN_TTL_MS,
        });
      }
    }
    for (const [signInId, record] of this.signIns) {
      if (record.expiresAt <= now) {
        this.signIns.delete(signInId);
      }
    }
  }
}

/** Credential-bearing requests never follow a redirect anywhere. */
const fetchWithoutRedirects = (
  url: string | URL,
  init?: RequestInit,
): Promise<Response> => fetch(url, { ...init, redirect: 'error' });

function clientInformationOf(client: McpOAuthClient): {
  client_id: string;
  client_secret?: string;
} {
  return {
    client_id: client.clientId,
    ...(client.clientSecret === undefined
      ? {}
      : { client_secret: client.clientSecret }),
  };
}

function tokensOf(
  tokens: OAuthTokens,
  resource: string,
  previousRefresh?: string,
): McpOAuthTokens {
  const refreshToken = tokens.refresh_token ?? previousRefresh;
  return {
    accessToken: tokens.access_token,
    ...(refreshToken === undefined ? {} : { refreshToken }),
    ...(tokens.expires_in === undefined
      ? {}
      : { expiresAt: Date.now() + tokens.expires_in * 1000 }),
    ...(tokens.scope === undefined ? {} : { scope: tokens.scope }),
    resource,
  };
}

/**
 * An OpenID provider issues a refresh token only for `offline_access`, so a
 * sign-in that asks for scopes also asks for it where the authorization server
 * lists it; with no scope asked for, the server's default grant is left as is.
 */
function withOfflineAccess(
  scope: string | undefined,
  metadata: AuthorizationServerMetadata | undefined,
): string | undefined {
  if (
    scope === undefined ||
    metadata?.scopes_supported?.includes(OFFLINE_ACCESS) !== true
  ) {
    return scope;
  }
  const words = scope.split(' ').filter((word) => word !== '');
  return words.includes(OFFLINE_ACCESS)
    ? scope
    : [...words, OFFLINE_ACCESS].join(' ');
}

/**
 * The resource the tokens are asked for: what the server's own metadata names
 * when it covers the server URL, else the URL itself.
 */
function resourceOf(url: string, advertised: string | undefined): string {
  if (
    advertised !== undefined &&
    checkResourceAllowed({
      requestedResource: url,
      configuredResource: advertised,
    })
  ) {
    return advertised;
  }
  return url;
}

/** Tokens issued for one URL are sent to that server only. */
function sameResource(resource: string, url: string | undefined): boolean {
  if (url === undefined) {
    return false;
  }
  return (
    resource.replace(/\/+$/, '') === url.replace(/\/+$/, '') ||
    checkResourceAllowed({
      requestedResource: url,
      configuredResource: resource,
    })
  );
}

/** The status a refused code exchange leaves: a wrong client ID or secret said as such. */
function refusedSignInDetail(error: unknown, mask: TextMask): string {
  return refusedTheClient(error)
    ? 'The provider refused the client ID or secret — correct them and sign in again'
    : `The provider refused the last sign-in: ${errorText(error, mask)}`;
}

function oauthErrorIs(error: unknown, ...codes: OAuthErrorCode[]): boolean {
  return (
    error instanceof OAuthError &&
    codes.some((code) => error.code === String(code))
  );
}

/** RFC 9207: the callback's `iss` names the authorization server the sign-in began at. */
function fromExpectedIssuer(
  iss: string | undefined,
  metadata: AuthorizationServerMetadata | undefined,
): boolean {
  try {
    validateAuthorizationResponseIssuer({
      iss,
      expectedIssuer: metadata?.issuer,
      issParameterSupported:
        metadata?.authorization_response_iss_parameter_supported === true,
    });
    return true;
  } catch (error) {
    if (error instanceof IssuerMismatchError) {
      return false;
    }
    throw error;
  }
}

function refusedTheClient(error: unknown): boolean {
  return (
    oauthErrorIs(
      error,
      OAuthErrorCode.InvalidClient,
      OAuthErrorCode.UnauthorizedClient,
    ) ||
    /invalid_client|unauthorized_client|client authentication/i.test(
      errorText(error),
    )
  );
}

/** What a failure says, without the secrets the provider may have repeated in it. */
function errorText(error: unknown, mask: TextMask = redactSecrets): string {
  const text = mask(error instanceof Error ? error.message : String(error));
  return text.length > 300 ? `${text.slice(0, 300)}…` : text;
}
