import { describe, expect, it, vi } from 'vitest';

import type { StdioRpc } from './agent-descriptor';
import { CODEX_DESCRIPTOR } from './codex';
import { CODEX_ACCOUNT_PROBE, codexAccountOf } from './codex-account';

describe('codexAccountOf', () => {
  it('names a ChatGPT login by its address and plan', () => {
    expect(
      codexAccountOf({
        account: {
          type: 'chatgpt',
          email: 'dev@example.com',
          planType: 'plus',
          workspaceName: null,
        },
        userId: 'user-1',
        requiresOpenaiAuth: true,
      }),
    ).toEqual({
      email: 'dev@example.com',
      organization: null,
      plan: 'ChatGPT Plus',
    });
  });

  it('names the workspace of a ChatGPT workspace login as its organization', () => {
    expect(
      codexAccountOf({
        account: {
          type: 'chatgpt',
          email: 'dev@example.com',
          planType: 'enterprise',
          workspaceName: 'Acme',
        },
      }),
    ).toEqual({
      email: 'dev@example.com',
      organization: 'Acme',
      plan: 'ChatGPT Enterprise',
    });
  });

  it('leaves out a workspace name that is an address', () => {
    expect(
      codexAccountOf({
        account: {
          type: 'chatgpt',
          email: 'dev@example.com',
          planType: 'team',
          workspaceName: 'dev@example.com',
        },
      }),
    ).toEqual({
      email: 'dev@example.com',
      organization: null,
      plan: 'ChatGPT Team',
    });
  });

  it.each([
    ['free', 'ChatGPT Free'],
    ['Plus', 'ChatGPT Plus'],
    [null, 'ChatGPT'],
    ['something-new', 'ChatGPT'],
    ['constructor', 'ChatGPT'],
  ])('writes planType %s as %s', (planType, plan) => {
    expect(
      codexAccountOf({
        account: {
          type: 'chatgpt',
          email: 'dev@example.com',
          planType,
          workspaceName: null,
        },
      })?.plan,
    ).toBe(plan);
  });

  it('names an API-key login without an address', () => {
    expect(
      codexAccountOf({ account: { type: 'apiKey' }, requiresOpenaiAuth: true }),
    ).toEqual({ email: null, organization: null, plan: 'API key' });
  });

  it('names no account when codex reports none (signed out)', () => {
    expect(
      codexAccountOf({ account: null, requiresOpenaiAuth: true }),
    ).toBeNull();
  });

  it.each([
    ['an absent result', undefined],
    ['a null result', null],
    ['a result that is not an object', 'garbage'],
    ['an array', ['account']],
    ['an account that is not an object', { account: 7 }],
    [
      'an account type this build does not name',
      { account: { type: 'agentIdentity' } },
    ],
  ])('reads %s as no account', (_label, result) => {
    expect(codexAccountOf(result)).toBeNull();
  });
});

describe('CODEX_ACCOUNT_PROBE', () => {
  it('asks initialize, then the initialized notice, then account/read, over app-server', async () => {
    const sent: string[] = [];
    const rpc: StdioRpc = {
      request: vi.fn((method: string) => {
        sent.push(method);
        return Promise.resolve(
          method === 'account/read' ? { account: { type: 'apiKey' } } : {},
        );
      }),
      notify: vi.fn((method: string) => {
        sent.push(method);
      }),
    };

    await expect(CODEX_ACCOUNT_PROBE.ask(rpc)).resolves.toEqual({
      email: null,
      organization: null,
      plan: 'API key',
    });
    expect(CODEX_ACCOUNT_PROBE.args).toEqual(['app-server']);
    expect(rpc.request).toHaveBeenCalledWith(
      'initialize',
      expect.objectContaining({
        clientInfo: expect.objectContaining({ name: 'geniro' }),
      }),
    );
    expect(sent).toEqual(['initialize', 'initialized', 'account/read']);
  });

  it('lets a failed request reach its caller, which then reads no account', async () => {
    const rpc: StdioRpc = {
      request: () => Promise.reject(new Error('the CLI replied with an error')),
      notify: () => undefined,
    };

    await expect(CODEX_ACCOUNT_PROBE.ask(rpc)).rejects.toThrow(
      'the CLI replied with an error',
    );
  });

  it('is the account probe of the codex login probe', () => {
    expect(CODEX_DESCRIPTOR.loginProbe?.accountProbe).toBe(CODEX_ACCOUNT_PROBE);
  });
});
