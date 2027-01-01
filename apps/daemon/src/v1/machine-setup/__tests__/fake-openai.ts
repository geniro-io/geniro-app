import { generateKeyPairSync, sign } from 'node:crypto';

const ISSUER = 'https://auth.openai.test';
const API = 'https://api.openai.test/v1';

export interface FakeOpenAi {
  issuer: string;
  api: string;
  fetch: typeof fetch;
  /** Stands in for the browser: follows the page and comes back the way the vendor would send it. */
  browser: (url: string) => Promise<void>;
  /** Every page the browser was sent to. */
  pages: URL[];
  /** The last page this computer itself showed in the browser. */
  told: string;
  /** Every form posted, by the last word of its address. */
  posted: { to: string; form: URLSearchParams }[];
  account: { subject: string; allowed: boolean; scope: string };
  /** What the renewal answers instead of new tokens. */
  refreshRefusal: { status: number; body: unknown } | null;
  /** How many codes the exchange refuses from now on. */
  codesRefused: number;
  /** What the sign-out answers. */
  revokeStatus: number;
  answer: (query: URLSearchParams) => void;
}

/** OpenAI's sign-in for apps on the user's own machines, as its guide describes it. */
export function fakeOpenAi(): FakeOpenAi {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', {
    modulusLength: 2048,
  });
  const nonces = new Map<string, { nonce: string; clientId: string }>();
  let made = 0;
  const jwt = (claims: Record<string, unknown>): string => {
    const part = (value: unknown): string =>
      Buffer.from(JSON.stringify(value)).toString('base64url');
    const body = `${part({ alg: 'RS256', kid: 'k1' })}.${part(claims)}`;
    return `${body}.${sign('RSA-SHA256', Buffer.from(body), privateKey).toString('base64url')}`;
  };
  const json = (body: unknown, status = 200): Response =>
    new Response(JSON.stringify(body), { status });
  const fake: FakeOpenAi = {
    issuer: ISSUER,
    api: API,
    pages: [],
    told: '',
    posted: [],
    account: {
      subject: 'user-1',
      allowed: true,
      scope:
        'chatgpt.tokens.use.direct email offline_access openid profile resource.invoke',
    },
    refreshRefusal: null,
    codesRefused: 0,
    revokeStatus: 200,
    answer: () => undefined,
    fetch: async (input, init) => {
      const url = new URL(String(input));
      if (url.pathname === '/.well-known/openid-configuration') {
        return json({
          issuer: ISSUER,
          authorization_endpoint: `${ISSUER}/authorize`,
          token_endpoint: `${ISSUER}/token`,
          revocation_endpoint: `${ISSUER}/revoke`,
          jwks_uri: `${ISSUER}/jwks`,
        });
      }
      if (url.pathname === '/jwks') {
        return json({
          keys: [{ ...publicKey.export({ format: 'jwk' }), kid: 'k1' }],
        });
      }
      if (url.pathname === '/v1/models') {
        return json({ models: [] }, fake.account.allowed ? 200 : 403);
      }
      const form = new URLSearchParams(String(init?.body));
      fake.posted.push({ to: url.pathname.slice(1), form });
      if (url.pathname === '/revoke') {
        return new Response(null, { status: fake.revokeStatus });
      }
      made += 1;
      const tokens = {
        access_token: `access-token-${made}`,
        refresh_token: `refresh-token-${made}`,
        token_type: 'Bearer',
        expires_in: 3600,
        scope: fake.account.scope,
      };
      if (form.get('grant_type') === 'refresh_token') {
        return fake.refreshRefusal === null
          ? json(tokens)
          : json(fake.refreshRefusal.body, fake.refreshRefusal.status);
      }
      const asked = nonces.get(form.get('code') ?? '');
      if (fake.codesRefused > 0) {
        fake.codesRefused -= 1;
        return json({ error: 'invalid_grant' }, 400);
      }
      if (asked === undefined || asked.clientId !== form.get('client_id')) {
        return json({ error: 'invalid_grant' }, 400);
      }
      return json({
        ...tokens,
        id_token: jwt({
          iss: ISSUER,
          aud: asked.clientId,
          exp: Math.floor(Date.now() / 1000) + 3600,
          nonce: asked.nonce,
          sub: fake.account.subject,
          email: 'user@example.com',
        }),
      });
    },
    browser: async (url) => {
      const sent = await fetch(url, { redirect: 'manual' });
      const text = await sent.text();
      const next = sent.headers.get('location');
      if (next === null) {
        fake.told = text;
        return;
      }
      const page = new URL(next);
      fake.pages.push(page);
      const asked = page.searchParams;
      const known = asked.get('client_id')!;
      const clientId =
        known === 'dynamic_agent_client' ? 'oaiapp_issued' : known;
      const code = `code-${fake.pages.length}`;
      nonces.set(code, { nonce: asked.get('nonce')!, clientId });
      const back = new URL(asked.get('redirect_uri')!);
      back.search = new URLSearchParams({
        code,
        state: asked.get('state')!,
        client_id: clientId,
        iss: ISSUER,
      }).toString();
      fake.answer(back.searchParams);
      await fake.browser(back.href);
    },
  };
  return fake;
}
