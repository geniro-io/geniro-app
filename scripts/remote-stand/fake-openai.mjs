#!/usr/bin/env node
/**
 * OpenAI's sign-in for apps on a user's own machines, and the API it opens,
 * played on this Mac. The API's answers come from `fake-model.mjs`, but only for
 * a token that is still good.
 *
 *   node scripts/remote-stand/fake-openai.mjs <the model's origin>   prints its own origin
 *
 *   GET /played                     what it was asked so far, no token in it
 *   GET /played?allowed=false       from now on the account may not be used this way
 *   GET /played?refuse=2            the next two codes are refused, as of a plan that may not
 *   GET /played?lifetime=30         tokens made from now on last that many seconds
 */
import {
  createHash,
  generateKeyPairSync,
  randomBytes,
  sign,
} from 'node:crypto';
import { createServer } from 'node:http';

const [model] = process.argv.slice(2);
const { privateKey, publicKey } = generateKeyPairSync('rsa', {
  modulusLength: 2048,
});
const word = () => randomBytes(24).toString('base64url');
const now = () => Math.floor(Date.now() / 1000);
const codes = new Map();
/** Access tokens by the moment they end, refresh tokens by whose they are. */
const access = new Map();
const refresh = new Map();
const played = {
  allowed: true,
  refuse: 0,
  lifetime: 3600,
  pages: 0,
  registered: 0,
  sessions: 0,
  renewals: 0,
  refused: 0,
  revoked: 0,
  answers: 0,
};

function idToken(claims) {
  const part = (value) =>
    Buffer.from(JSON.stringify(value)).toString('base64url');
  const body = `${part({ alg: 'RS256', kid: 'stand' })}.${part(claims)}`;
  return `${body}.${sign('RSA-SHA256', Buffer.from(body), privateKey).toString('base64url')}`;
}

function tokensFor(clientId) {
  const tokens = {
    access_token: `stand-openai-access-${word()}`,
    refresh_token: `stand-openai-refresh-${word()}`,
    token_type: 'Bearer',
    expires_in: played.lifetime,
    scope:
      'openid profile email offline_access resource.invoke chatgpt.tokens.use.direct',
  };
  access.set(tokens.access_token, now() + played.lifetime);
  refresh.set(tokens.refresh_token, clientId);
  return tokens;
}

function authorize(query) {
  played.pages += 1;
  let clientId = query.get('client_id');
  if (clientId === 'dynamic_agent_client') {
    played.registered += 1;
    clientId = `stand-client-${played.registered}`;
  }
  const code = word();
  codes.set(code, {
    clientId,
    nonce: query.get('nonce'),
    challenge: query.get('code_challenge'),
    back: query.get('redirect_uri'),
  });
  const back = new URL(query.get('redirect_uri'));
  back.search = new URLSearchParams({
    code,
    state: query.get('state'),
    client_id: clientId,
    iss: origin,
  }).toString();
  return back.toString();
}

/** Every refresh token is good once: a second use is what a copied session looks like. */
function exchange(form) {
  const clientId = form.get('client_id');
  if (form.get('grant_type') === 'refresh_token') {
    if (refresh.get(form.get('refresh_token')) !== clientId) {
      played.refused += 1;
      return null;
    }
    refresh.delete(form.get('refresh_token'));
    played.renewals += 1;
    return tokensFor(clientId);
  }
  const asked = codes.get(form.get('code'));
  codes.delete(form.get('code'));
  if (played.refuse > 0) {
    played.refuse -= 1;
    return null;
  }
  const challenge = createHash('sha256')
    .update(form.get('code_verifier') ?? '')
    .digest('base64url');
  if (
    asked?.clientId !== clientId ||
    asked.challenge !== challenge ||
    asked.back !== form.get('redirect_uri')
  ) {
    played.refused += 1;
    return null;
  }
  played.sessions += 1;
  return {
    ...tokensFor(clientId),
    id_token: idToken({
      iss: origin,
      aud: clientId,
      exp: now() + 3600,
      nonce: asked.nonce,
      sub: 'stand-user',
      email: 'user@example.test',
    }),
  };
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url, origin);
  const chunks = [];
  for await (const chunk of req) {
    chunks.push(chunk);
  }
  const body = Buffer.concat(chunks);
  const form = new URLSearchParams(body.toString('utf8'));
  const json = (value, status = 200) => {
    res.writeHead(status, { 'content-type': 'application/json' });
    res.end(JSON.stringify(value));
  };
  switch (url.pathname) {
    case '/played':
      if (url.searchParams.has('allowed')) {
        played.allowed = url.searchParams.get('allowed') === 'true';
      }
      if (url.searchParams.has('refuse')) {
        played.refuse = Number(url.searchParams.get('refuse'));
      }
      if (url.searchParams.has('lifetime')) {
        played.lifetime = Number(url.searchParams.get('lifetime'));
      }
      return json(played);
    case '/.well-known/openid-configuration':
      return json({
        issuer: origin,
        authorization_endpoint: `${origin}/authorize`,
        token_endpoint: `${origin}/token`,
        revocation_endpoint: `${origin}/revoke`,
        jwks_uri: `${origin}/jwks`,
      });
    case '/jwks':
      return json({
        keys: [{ ...publicKey.export({ format: 'jwk' }), kid: 'stand' }],
      });
    case '/authorize':
      res.writeHead(302, { location: authorize(url.searchParams) });
      return res.end();
    case '/token': {
      const tokens = exchange(form);
      return tokens === null
        ? json({ error: 'invalid_grant' }, 400)
        : json(tokens);
    }
    case '/revoke':
      played.revoked += refresh.delete(form.get('token')) ? 1 : 0;
      return json({});
  }
  const token = /^Bearer (.+)$/.exec(req.headers.authorization ?? '')?.[1];
  if (!url.pathname.startsWith('/v1/') || (access.get(token) ?? 0) <= now()) {
    played.refused += 1;
    return json(
      {
        error: {
          code: 'token_expired',
          message: 'the stand knows no such token',
        },
      },
      401,
    );
  }
  if (!played.allowed) {
    return json({ error: { message: 'not for this account' } }, 403);
  }
  if (url.pathname === '/v1/models') {
    return json({ models: [], data: [] });
  }
  played.answers += 1;
  const answer = await fetch(`${model}${url.pathname}`, {
    method: req.method,
    headers: { 'content-type': 'application/json' },
    body,
  });
  res.writeHead(answer.status, {
    'content-type': answer.headers.get('content-type'),
  });
  for await (const chunk of answer.body) {
    res.write(chunk);
  }
  return res.end();
});
let origin = '';
server.listen(0, '127.0.0.1', () => {
  origin = `http://127.0.0.1:${server.address().port}`;
  console.log(origin);
});
