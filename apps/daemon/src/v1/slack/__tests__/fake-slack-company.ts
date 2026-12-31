import { createHash } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';

export const COMPANY_CLIENT_ID = '1303449302130.1303052944333';
/** Answers of Slack that hold these must never reach a row, a log or a response. */
export const COMPANY_SECRETS = ['client-secret-of-a-bot', 'signing-secret'];

interface MadeApp {
  name: string;
  owner: string;
  controlled: boolean;
  deleted: boolean;
}

const KEY_METHODS: ReadonlySet<string> = new Set([
  'apps.manifest.create',
  'apps.manifest.delete',
  'apps.managedInstall',
  'apps.connectManager',
  'apps.disconnectManager',
  'auth.revoke',
]);

/** The company app as Slack keeps it: its sign-in, its keys and the bots it made, each with the tokens of one of the fake's apps. */
export class FakeSlackCompany {
  /** Who presses Allow. */
  person = 'UOWNER';
  /** How long a key works, in seconds. */
  lifetime = 43_200;
  /** What `auth.revoke` says came of it. */
  revokes = true;
  /** Slack's page to install by hand, given with a refused install. */
  installUrl: string | null = null;
  readonly made: MadeApp[] = [];
  /** The keys that work now. */
  readonly keys = new Map<string, string>();
  readonly manifests: Record<string, unknown>[] = [];
  /** Every method a key was used for, in order. */
  readonly did: string[] = [];
  private readonly codes = new Map<string, URLSearchParams>();
  /** The refresh tokens that work now. */
  readonly refreshes = new Map<string, string>();
  private count = 0;

  constructor(
    private readonly apps: readonly { appToken: string; botToken: string }[],
    private readonly refusalOf: (method: string) => string | undefined,
  ) {}

  /** The press on Allow, or on Cancel: where Slack sends the browser. */
  allow(authorizeUrl: string, pressed: 'allow' | 'cancel' = 'allow'): string {
    const asked = new URL(authorizeUrl).searchParams;
    const back = new URL(asked.get('redirect_uri')!);
    back.searchParams.set('state', asked.get('state')!);
    if (pressed === 'cancel') {
      back.searchParams.set('error', 'access_denied');
      return back.toString();
    }
    const code = `code-${++this.count}-0123456789`;
    this.codes.set(code, asked);
    back.searchParams.set('code', code);
    return back.toString();
  }

  /** Slack's page with Allow, for a stand. */
  page(request: IncomingMessage, response: ServerResponse): void {
    const link = (words: string, pressed: 'allow' | 'cancel'): string =>
      `<p><a href="${this.allow(`http://slack.test${request.url!}`, pressed)}">${words}</a></p>`;
    response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    response.end(
      `<h1>Allow Geniro company app to access Slack</h1>${link('Allow', 'allow')}${link('Cancel', 'cancel')}`,
    );
  }

  /** Null for a method that is not the company app's. */
  answer(
    method: string,
    key: string | undefined,
    fields: Record<string, string>,
  ): object | null {
    if (method === 'oauth.v2.access') {
      return this.exchange(fields);
    }
    if (!KEY_METHODS.has(method)) {
      return null;
    }
    this.did.push(method);
    const refusal = this.refusalOf(method);
    if (refusal !== undefined) {
      return method === 'apps.managedInstall' && this.installUrl !== null
        ? { ...no(refusal), oauth_authorize_url: this.installUrl }
        : no(refusal);
    }
    if (method === 'auth.revoke') {
      if (!this.revokes) {
        return { ok: true, revoked: false };
      }
      return this.keys.delete(key!) || this.refreshes.delete(key!)
        ? { ok: true, revoked: true }
        : no('token_revoked');
    }
    const person = this.keys.get(key ?? '');
    if (person === undefined) {
      return no('token_revoked');
    }
    if (method === 'apps.manifest.create') {
      return this.create(person, fields);
    }
    const app = this.made[Number(fields.app_id?.slice(1)) - 1];
    if (app === undefined || app.deleted || app.owner !== person) {
      return no('app_not_found');
    }
    return this.change(method, app);
  }

  isGone(index: number): boolean {
    return this.made[index]?.deleted === true;
  }

  handleOf(index: number): string | null {
    const name = this.made[index]?.name;
    return name === undefined
      ? null
      : name.toLowerCase().replace(/[^a-z0-9._-]/g, '_');
  }

  private exchange(fields: Record<string, string>): object {
    const refusal = this.refusalOf('oauth.v2.access');
    if (refusal !== undefined) {
      return no(refusal);
    }
    if (fields.client_id !== COMPANY_CLIENT_ID) {
      return no('invalid_client_id');
    }
    if (fields.grant_type === 'refresh_token') {
      const person = this.refreshes.get(fields.refresh_token!);
      this.refreshes.delete(fields.refresh_token!);
      return person === undefined
        ? no('invalid_refresh_token')
        : { ok: true, ...this.key(person) };
    }
    const asked = this.codes.get(fields.code!);
    this.codes.delete(fields.code!);
    if (asked === undefined) {
      return no('invalid_code');
    }
    if (asked.get('redirect_uri') !== fields.redirect_uri) {
      return no('bad_redirect_uri');
    }
    const challenge = createHash('sha256')
      .update(fields.code_verifier ?? '')
      .digest('base64url');
    if (asked.get('code_challenge') !== challenge) {
      return no('invalid_code_verifier');
    }
    return {
      ok: true,
      app_id: 'ACOMPANY',
      team: { id: 'T1', name: 'Acme' },
      enterprise: null,
      authed_user: { id: this.person, ...this.key(this.person) },
    };
  }

  private key(person: string): object {
    const number = ++this.count;
    const access = `xoxe.xoxp-1-company-key-${number}`;
    const refresh = `xoxe-1-company-refresh-${number}`;
    this.keys.set(access, person);
    this.refreshes.set(refresh, person);
    return {
      access_token: access,
      refresh_token: refresh,
      expires_in: this.lifetime,
      token_type: 'user',
    };
  }

  private create(owner: string, fields: Record<string, string>): object {
    const manifest = JSON.parse(fields.manifest!) as {
      display_information: { name: string };
    };
    this.manifests.push(manifest);
    this.made.push({
      name: manifest.display_information.name,
      owner,
      controlled: true,
      deleted: false,
    });
    return {
      ok: true,
      app_id: `A${this.made.length}`,
      credentials: {
        client_id: '1.2',
        client_secret: COMPANY_SECRETS[0],
        signing_secret: COMPANY_SECRETS[1],
      },
    };
  }

  private change(method: string, app: MadeApp): object {
    if (method === 'apps.connectManager') {
      if (app.controlled) {
        return no('app_already_managed');
      }
      app.controlled = true;
      return { ok: true };
    }
    if (!app.controlled) {
      return no(
        method === 'apps.disconnectManager'
          ? 'app_not_managed'
          : 'app_not_owned_by_manager_app',
      );
    }
    if (method === 'apps.manifest.delete') {
      app.deleted = true;
      return { ok: true };
    }
    if (method === 'apps.disconnectManager') {
      app.controlled = false;
      return { ok: true };
    }
    const tokens = this.apps[this.made.indexOf(app)]!;
    return {
      ok: true,
      app_id: `A${this.made.indexOf(app) + 1}`,
      api_access_tokens: {
        bot_access_token: tokens.botToken,
        app_level_token: tokens.appToken,
      },
    };
  }
}

function no(error: string): object {
  return { ok: false, error };
}
