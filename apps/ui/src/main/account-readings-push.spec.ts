import { describe, expect, it, vi } from 'vitest';

import { detection } from '../renderer/__tests__/settings-attention-fixtures';
import type { DaemonHandle } from '../shared/contracts';
import {
  accountReadingsOf,
  shareAccountReadings,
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

describe('shareAccountReadings', () => {
  const taken = [
    detection('claude', {
      loggedIn: true,
      profileLogins: { '/held': false, '/back': null, '/new': true },
      unreadableProfiles: ['/back'],
    }),
    detection('codex', { found: false, loggedIn: null }),
  ];

  it('sends the reading and answers each account as the daemon knows it now', async () => {
    const sent: { url: string; body: string }[] = [];
    const shown = await shareAccountReadings(
      HANDLE,
      { detections: taken, at: 7 },
      () => undefined,
      ((url: string, init: RequestInit) => {
        sent.push({ url, body: String(init.body) });
        return Promise.resolve(
          Response.json({
            accounts: [
              { agent: 'claude', configDir: null, login: 'signed-out' },
              { agent: 'claude', configDir: '/held', login: 'unreadable' },
              { agent: 'claude', configDir: '/back', login: 'signed-in' },
              { agent: 'claude', configDir: '/new', login: 'unknown' },
            ],
          }),
        );
      }) as unknown as typeof fetch,
    );

    expect(sent.map(({ url }) => url)).toEqual([
      'http://127.0.0.1:47615/v1/auth/accounts/readings',
    ]);
    expect(JSON.parse(sent[0]!.body)).toEqual(accountReadingsOf(taken, 7));
    expect(shown[0]).toMatchObject({
      loggedIn: false,
      profileLogins: { '/held': null, '/back': true, '/new': true },
      unreadableProfiles: ['/held'],
    });
    expect(shown[0]!.loginUnreadable).toBeUndefined();
    expect(shown[1]).toBe(taken[1]);
  });

  it('keeps what the CLIs said without a daemon, or with one that does not answer', async () => {
    const report = vi.fn();
    const reading = { detections: taken, at: 7 };
    await expect(shareAccountReadings(null, reading, report)).resolves.toBe(
      taken,
    );
    expect(report).not.toHaveBeenCalled();

    await expect(
      shareAccountReadings(HANDLE, reading, report, () =>
        Promise.resolve(new Response(null, { status: 503 })),
      ),
    ).resolves.toBe(taken);
    expect(report).toHaveBeenCalledWith(expect.stringContaining('503'));
  });
});
