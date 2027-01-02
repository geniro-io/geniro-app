import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  type FakeOpenAi,
  fakeOpenAi,
} from '../../../machine-setup/__tests__/fake-openai';
import {
  LoginNotAllowedError,
  type SignInAsk,
} from '../../../machines/adapters/machine-login';
import { type CodexGrant, CodexMachineLogin } from './codex-machine-login';

const HOUR = 60 * 60_000;

describe('CodexMachineLogin', () => {
  let openAi: FakeOpenAi;
  let now: number;
  let opened: string[];
  const lapsed = vi.fn();

  const loginIn = (folder: string, windowless: boolean): CodexMachineLogin =>
    new CodexMachineLogin(
      { place: { secretsFile: join(folder, 'secrets.json') }, windowless },
      async () => null,
      lapsed,
      { userDataDir: folder, ...openAi, now: () => now },
    );
  const folder = (): string => mkdtempSync(join(tmpdir(), 'codex-login-'));
  const ask = (): SignInAsk => ({
    signal: AbortSignal.timeout(20_000),
    renew: false,
    open: async (url) => {
      opened.push(url);
      await openAi.browser(url);
    },
    waits: () => undefined,
    hosts: [],
    code: () => undefined,
  });
  const machine = (id: string) => ({ id, geniroId: `geniro-${id}` });

  beforeEach(() => {
    openAi = fakeOpenAi();
    now = Date.now();
    opened = [];
    lapsed.mockReset();
  });

  it('names the account of the first server for the second, and still waits for a press there', async () => {
    const mac = loginIn(folder(), false);
    expect(await mac.offer()).toMatchObject({ kind: 'ask' });
    const first = await mac.grant(machine('one'), ask());
    expect(await mac.offer()).toMatchObject({ kind: 'ask' });
    const second = await mac.grant(machine('two'), ask());

    const [one, two] = openAi.pages.map(({ searchParams }) => searchParams);
    expect(one!.get('client_id')).toBe('dynamic_agent_client');
    expect(one!.get('agent_name_hint')).toBe('Geniro');
    expect(two!.get('client_id')).toBe('oaiapp_issued');
    expect(two!.get('id_token_hint')).toMatch(/^ey/);
    expect(two!.has('agent_name_hint')).toBe(false);
    expect(two!.get('ext_agent_host_id')).not.toBe(
      one!.get('ext_agent_host_id'),
    );
    expect(first.refreshToken).not.toBe(second.refreshToken);
  });

  it('puts no token on the command line that opens the browser', async () => {
    const mac = loginIn(folder(), false);
    await mac.grant(machine('one'), ask());
    await mac.grant(machine('two'), ask());
    for (const url of opened) {
      expect(url).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/start\/[0-9a-f]{32}$/);
    }
  });

  it('refuses an answer to another sign-in and one of another account', async () => {
    const mac = loginIn(folder(), false);
    openAi.answer = (query) => query.set('state', 'made-up');
    await expect(mac.grant(machine('one'), ask())).rejects.toThrow(
      'not to this sign-in',
    );
    openAi.answer = () => undefined;
    await mac.grant(machine('one'), ask());
    openAi.account.subject = 'user-2';
    await expect(mac.grant(machine('two'), ask())).rejects.toThrow(
      'Another ChatGPT account',
    );
  });

  it('goes on with the registration OpenAI issued when its first code is refused, in the same tab', async () => {
    const mac = loginIn(folder(), false);
    openAi.codesRefused = 1;
    const grant = await mac.grant(machine('one'), ask());

    expect(grant.clientId).toBe('oaiapp_issued');
    expect(opened).toHaveLength(1);
    const [first, second] = openAi.pages.map(
      ({ searchParams }) => searchParams,
    );
    expect(second!.get('client_id')).toBe('oaiapp_issued');
    expect(second!.has('agent_name_hint')).toBe(false);
    expect(second!.get('ext_agent_host_id')).toBe(
      first!.get('ext_agent_host_id'),
    );
    for (const fresh of ['state', 'nonce', 'code_challenge']) {
      expect(second!.get(fresh)).not.toBe(first!.get(fresh));
    }
    expect(openAi.told).toContain('Signed in');
  });

  it('says what OpenAI answered and that the plan may be why, asks no third time, and can be tried again', async () => {
    const mac = loginIn(folder(), false);
    openAi.codesRefused = 3;
    await expect(mac.grant(machine('one'), ask())).rejects.toThrow(
      'refused this account twice: 400 (invalid_grant). It may need a Plus or Pro plan.',
    );
    expect(openAi.pages).toHaveLength(2);
    expect(openAi.told).toContain('Not signed in');
    expect(await mac.offer()).toMatchObject({ kind: 'ask' });
  });

  it('ends the session of a sign-in given up while its code was exchanged', async () => {
    const given = new AbortController();
    const { fetch } = openAi;
    openAi.fetch = async (input, init) => {
      const answer = await fetch(input, init);
      if (String(input).endsWith('/v1/models')) {
        given.abort(new Error('given up'));
      }
      return answer;
    };
    await expect(
      loginIn(folder(), false).grant(machine('one'), {
        ...ask(),
        signal: given.signal,
      }),
    ).rejects.toThrow('given up');
    await vi.waitFor(() => expect(openAi.posted.at(-1)!.to).toBe('revoke'));
  });

  it('says that OpenAI is out of reach, not that nobody signed in', async () => {
    openAi.fetch = async () => {
      throw new DOMException('timed out', 'TimeoutError');
    };
    await expect(
      loginIn(folder(), false).grant(machine('one'), ask()),
    ).rejects.toThrow('OpenAI did not answer. Check the internet connection');
    expect(opened).toEqual([]);
  });

  it('says so, and offers no second try, when OpenAI does not allow the account', async () => {
    const mac = loginIn(folder(), false);
    openAi.account.allowed = false;
    await expect(mac.grant(machine('one'), ask())).rejects.toBeInstanceOf(
      LoginNotAllowedError,
    );
    expect(await mac.offer()).toMatchObject({ kind: 'unavailable' });
  });

  it('does not take a sign-in that may not use the plan', async () => {
    const mac = loginIn(folder(), false);
    openAi.account.scope = 'openid profile email';
    await expect(mac.grant(machine('one'), ask())).rejects.toThrow(
      'share your plan',
    );
    expect(await mac.offer()).toMatchObject({ kind: 'ask' });
  });

  describe('on the server', () => {
    let grant: CodexGrant;
    let server: CodexMachineLogin;
    let home: string;

    beforeEach(async () => {
      grant = await loginIn(folder(), false).grant(machine('one'), ask());
      home = folder();
      server = loginIn(home, true);
      await server.accept(grant);
    });

    it('renews the session by itself, once for several asks, and keeps the replacement over a restart', async () => {
      await server.renew();
      expect(renewals()).toHaveLength(0);
      now += HOUR;
      await Promise.all([server.renew(), server.renew()]);
      expect(renewals()).toEqual([grant.refreshToken]);

      const restarted = loginIn(home, true);
      await restarted.load();
      now += HOUR;
      await restarted.renew();
      expect(renewals()).toHaveLength(2);
      expect(renewals()[1]).not.toBe(grant.refreshToken);
    });

    it('goes on with a token that still works while OpenAI is out of reach', async () => {
      openAi.refreshRefusal = { status: 503, body: {} };
      now += HOUR - 5 * 60_000;
      await expect(server.renew()).resolves.toBeUndefined();
      now += 6 * 60_000;
      await expect(server.renew()).rejects.toThrow('503');
      expect(lapsed).not.toHaveBeenCalled();
    });

    it('reports a session OpenAI ended', async () => {
      openAi.refreshRefusal = {
        status: 400,
        body: { error: 'refresh_token_invalidated' },
      };
      now += 2 * HOUR;
      await expect(server.renew()).rejects.toThrow('400');
      expect(lapsed).toHaveBeenCalledOnce();
    });

    it('has the session ended by OpenAI when it is forgotten', async () => {
      expect(await server.forget()).toBe('ended');
      const { to, form } = openAi.posted.at(-1)!;
      expect(to).toBe('revoke');
      expect(form.get('token')).toBe(grant.refreshToken);
    });

    it('gives codex a program to ask, never the token', () => {
      const { args, env } = server.launch();
      expect(args.join(' ')).toContain('model_provider="geniro_chatgpt"');
      expect(args.join(' ')).toContain('auth.command');
      expect([...args, ...Object.values(env)].join(' ')).not.toContain(
        grant.accessToken,
      );
    });

    it('still describes the provider after a sign-in of its own, so earlier chats open', async () => {
      await server.ownedHere();
      const args = server.launch().args.join(' ');
      expect(args).not.toContain('model_provider="');
      expect(args).toContain('geniro_chatgpt.requires_openai_auth=true');
    });
  });

  function renewals(): (string | null)[] {
    return openAi.posted
      .filter(({ form }) => form.get('grant_type') === 'refresh_token')
      .map(({ form }) => form.get('refresh_token'));
  }
});
