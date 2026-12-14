import { describe, expect, it } from 'vitest';

import { detection } from '../renderer/__tests__/settings-attention-fixtures';
import type { DaemonHandle } from '../shared/contracts';
import {
  accountReadingsOf,
  AccountReadingsPush,
} from './account-readings-push';

const HANDLE: DaemonHandle = {
  host: '127.0.0.1',
  port: 47615,
  token: 'launch-token',
  version: '0.0.0',
  startedAt: new Date(0).toISOString(),
};

describe('accountReadingsOf', () => {
  it('names every account of an installed CLI with its own answer, a withheld login apart from a sign-out', () => {
    expect(
      accountReadingsOf(
        [
          detection('claude', {
            loggedIn: null,
            loginUnreadable: true,
            profileLogins: { '/out': false, '/held': null, '/in': true },
            unreadableProfiles: ['/held'],
          }),
          detection('grok', { loggedIn: null }),
          detection('codex', { found: false, loggedIn: null }),
        ],
        42,
      ),
    ).toEqual({
      at: 42,
      accounts: [
        { agent: 'claude', configDir: null, login: 'unreadable' },
        { agent: 'claude', configDir: '/out', login: 'signed-out' },
        { agent: 'claude', configDir: '/held', login: 'unreadable' },
        { agent: 'claude', configDir: '/in', login: 'signed-in' },
        { agent: 'grok', configDir: null, login: 'unknown' },
      ],
    });
  });
});

describe('AccountReadingsPush', () => {
  it('sends a later reading that says the same, since when it was taken is news', async () => {
    const calls: { url: string; body: string }[] = [];
    const push = new AccountReadingsPush(() => undefined, ((
      url: string,
      init: RequestInit,
    ) => {
      calls.push({ url, body: String(init.body) });
      return Promise.resolve(new Response(null, { status: 204 }));
    }) as unknown as typeof fetch);
    await push.pushIfChanged(HANDLE, accountReadingsOf([], 1));
    await push.pushIfChanged(HANDLE, accountReadingsOf([], 2));

    expect(calls.map(({ url }) => url)).toEqual([
      'http://127.0.0.1:47615/v1/auth/accounts/readings',
      'http://127.0.0.1:47615/v1/auth/accounts/readings',
    ]);
    expect(JSON.parse(calls[1]!.body)).toEqual({ at: 2, accounts: [] });
  });
});
