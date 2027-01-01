import {
  createHash,
  createPublicKey,
  randomBytes,
  verify,
  type webcrypto,
} from 'node:crypto';

import { z } from 'zod';

export const CHATGPT_SCOPES =
  'openid profile email offline_access resource.invoke chatgpt.tokens.use.direct';
const PLAN_SCOPE = 'chatgpt.tokens.use.direct';
/** Stands for "register this app now"; never kept and never used for tokens. */
const FIRST_TIME_CLIENT = 'dynamic_agent_client';
const AGENT_NAME = 'Geniro';
const CLOCK_SKEW_S = 60;

const pageOf = (origin: string) =>
  z.url().refine((url) => new URL(url).origin === origin);

/** The vendor's own list of its addresses, each held to the vendor's origin. */
export function endpointsSchema(issuer: string) {
  const page = pageOf(new URL(issuer).origin);
  return z.object({
    issuer: z.literal(issuer),
    authorization_endpoint: page,
    token_endpoint: page,
    revocation_endpoint: page,
    jwks_uri: page,
  });
}
export type ChatGptEndpoints = z.infer<ReturnType<typeof endpointsSchema>>;

export const tokensSchema = z.object({
  access_token: z.string().min(10),
  refresh_token: z.string().min(10),
  id_token: z.string().optional(),
  expires_in: z.number().positive(),
  scope: z.string().optional(),
});
export type ChatGptTokens = z.infer<typeof tokensSchema>;

/** The registration one ChatGPT account made for this app: what a second sign-in is asked with. */
export interface ChatGptAccount {
  clientId: string;
  subject: string;
  email: string | null;
  idToken: string;
}

/** What a page for a registration OpenAI already issued is asked with; the hints only once an account signed in by it. */
export type KnownClient = Pick<ChatGptAccount, 'clientId'> &
  Partial<Pick<ChatGptAccount, 'email' | 'idToken'>>;

export interface Attempt {
  state: string;
  nonce: string;
  verifier: string;
}

export function newAttempt(): Attempt {
  const word = (): string => randomBytes(32).toString('base64url');
  return { state: word(), nonce: word(), verifier: word() };
}

/** A name for the machine that is the same every time and tells nothing of it. */
export function hostIdOf(geniroId: string): string {
  const hex = createHash('sha256')
    .update(`chatgpt-host:${geniroId}`)
    .digest('hex');
  const variant = ((Number.parseInt(hex[16]!, 16) & 0x3) | 0x8).toString(16);
  return `urn:uuid:${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-${variant}${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

export function authorizeUrl(
  endpoint: string,
  options: {
    known: KnownClient | null;
    hostId: string;
    redirectUri: string;
    resource: string;
    attempt: Attempt;
  },
): string {
  const { known, attempt } = options;
  const url = new URL(endpoint);
  url.search = new URLSearchParams({
    response_type: 'code',
    client_id: known?.clientId ?? FIRST_TIME_CLIENT,
    ...(known === null ? { agent_name_hint: AGENT_NAME } : {}),
    ...(known?.idToken ? { id_token_hint: known.idToken } : {}),
    ...(known?.email ? { login_hint: known.email } : {}),
    ext_agent_host_id: options.hostId,
    redirect_uri: options.redirectUri,
    scope: CHATGPT_SCOPES,
    resource: options.resource,
    state: attempt.state,
    nonce: attempt.nonce,
    code_challenge_method: 'S256',
    code_challenge: createHash('sha256')
      .update(attempt.verifier)
      .digest('base64url'),
  }).toString();
  return url.toString();
}

export type Returned =
  { ok: true; code: string; clientId: string } | { ok: false; problem: string };

/** What the browser brought back, checked against what was asked. */
export function readReturn(
  query: URLSearchParams,
  {
    known,
    state,
    issuer,
  }: { known: KnownClient | null; state: string; issuer: string },
): Returned {
  const refuse = (problem: string): Returned => ({ ok: false, problem });
  if (query.get('state') !== state) {
    return refuse('The answer was not to this sign-in.');
  }
  const from = query.get('iss');
  if (from !== null && from !== issuer) {
    return refuse('The answer did not come from OpenAI.');
  }
  const error = query.get('error');
  if (error !== null) {
    return error === 'access_denied'
      ? refuse('The sign-in was declined in the browser.')
      : refuse(
          `OpenAI refused the sign-in${inBrackets(errorCode({ error }))}.`,
        );
  }
  const code = query.get('code');
  const issued = query.get('client_id');
  if (code === null) {
    return refuse('The answer had no code in it.');
  }
  if (known !== null) {
    return issued !== null && issued !== known.clientId
      ? refuse('OpenAI answered for another registration.')
      : { ok: true, code, clientId: known.clientId };
  }
  return issued === null || issued === '' || issued === FIRST_TIME_CLIENT
    ? refuse('OpenAI did not finish registering Geniro.')
    : { ok: true, code, clientId: issued };
}

export function allowsPlan(tokens: ChatGptTokens): boolean {
  return (tokens.scope ?? CHATGPT_SCOPES).split(' ').includes(PLAN_SCOPE);
}

const headerSchema = z.object({ alg: z.literal('RS256'), kid: z.string() });
const claimsSchema = z.object({
  iss: z.string(),
  aud: z.union([z.string(), z.array(z.string())]),
  exp: z.number(),
  nonce: z.string(),
  sub: z.string().min(1),
  email: z.string().optional(),
});
export const keysSchema = z.object({
  keys: z.array(z.looseObject({ kid: z.string().optional() })),
});

/** Whose account it is, once the ID token is proved to be OpenAI's answer to this very attempt. */
export function readIdToken(
  idToken: string,
  {
    keys,
    issuer,
    clientId,
    nonce,
    now,
  }: {
    keys: z.infer<typeof keysSchema>;
    issuer: string;
    clientId: string;
    nonce: string;
    now: number;
  },
): { subject: string; email: string | null } {
  const [header = '', body = '', signature = '', ...more] = idToken.split('.');
  const json = (part: string): unknown =>
    JSON.parse(Buffer.from(part, 'base64url').toString('utf8'));
  const { kid } = headerSchema.parse(json(header));
  const key = keys.keys.find((known) => known.kid === kid);
  const signed =
    key !== undefined &&
    more.length === 0 &&
    verify(
      'RSA-SHA256',
      Buffer.from(`${header}.${body}`),
      createPublicKey({ key: key as webcrypto.JsonWebKey, format: 'jwk' }),
      Buffer.from(signature, 'base64url'),
    );
  if (!signed) {
    throw new Error('The ID token is not signed by OpenAI.');
  }
  const claims = claimsSchema.parse(json(body));
  if (
    claims.iss !== issuer ||
    ![claims.aud].flat().includes(clientId) ||
    claims.exp + CLOCK_SKEW_S < now / 1000 ||
    claims.nonce !== nonce
  ) {
    throw new Error('The ID token is not of this sign-in.');
  }
  return { subject: claims.sub, email: claims.email ?? null };
}

/** Refusals of a refresh that no second try helps: the user has to sign in again. */
const SPENT = new Set([
  'invalid_grant',
  'invalid_refresh_token',
  'token_expired',
  'refresh_token_expired',
  'refresh_token_invalidated',
  'refresh_token_reused',
]);

export function isSpent(answer: unknown): boolean {
  return SPENT.has(errorCode(answer) ?? '');
}

/** The word OpenAI names a refusal by, and nothing else of its answer: the rest may quote what was sent. */
export function errorCode(answer: unknown): string | null {
  const { error, code } = (answer ?? {}) as { error?: unknown; code?: unknown };
  const named =
    typeof error === 'object' && error !== null
      ? (error as { code?: unknown }).code
      : (error ?? code);
  return typeof named === 'string' && /^[a-z][a-z0-9_]{0,60}$/.test(named)
    ? named
    : null;
}

export function inBrackets(word: string | null): string {
  return word === null ? '' : ` (${word})`;
}
