import { describe, expect, it } from 'vitest';

import { GROK_DESCRIPTOR, readGrokLatest, readGrokLogin } from './grok';

const reply = (stdout: string, stderr = '') => ({
  stdout,
  stderr,
  exitCode: 0,
});

describe('readGrokLogin', () => {
  it('reads a signed-in account from isAuthenticated', () => {
    expect(
      readGrokLogin(
        reply(
          '{"status":"authenticated","isAuthenticated":true,"hasAccessToken":true,"userInfo":{"email":"a@b.c"}}',
        ),
      ),
    ).toBe(true);
  });

  it('reads isAuthenticated false as signed out', () => {
    expect(
      readGrokLogin(
        reply('{"status":"unauthenticated","isAuthenticated":false}'),
      ),
    ).toBe(false);
  });

  it('reads the plain "Not logged in" wording as signed out', () => {
    expect(readGrokLogin(reply('Not logged in\n'))).toBe(false);
    expect(readGrokLogin(reply('', 'Not logged in'))).toBe(false);
  });

  it('answers unknown for anything else', () => {
    expect(readGrokLogin(reply(''))).toBeNull();
    expect(readGrokLogin(reply('{"status":"authenticated"}'))).toBeNull();
    expect(readGrokLogin(reply('boom'))).toBeNull();
  });
});

describe('readGrokLatest', () => {
  it('trusts updateAvailable and reports latestVersion', () => {
    expect(
      readGrokLatest(
        '{"currentVersion":"2.0.9","installedVersion":"2.0.9","latestVersion":"2.1.0","updateAvailable":true}',
      ),
    ).toEqual({ available: true, latestVersion: '2.1.0' });
    expect(
      readGrokLatest('{"latestVersion":"2.0.9","updateAvailable":false}'),
    ).toEqual({ available: false, latestVersion: '2.0.9' });
  });

  it('answers unknown when the reply is not the documented shape', () => {
    expect(readGrokLatest('nope')).toEqual({
      available: null,
      latestVersion: null,
    });
    expect(readGrokLatest('{"latestVersion":""}')).toEqual({
      available: null,
      latestVersion: null,
    });
  });
});

describe('GROK_DESCRIPTOR', () => {
  it('runs a named configuration under GROK_HOME', () => {
    expect(GROK_DESCRIPTOR.loginProbe?.profileEnv?.('/p/x')).toEqual({
      GROK_HOME: '/p/x',
    });
  });

  it('owns its credentials and its config home', () => {
    expect(GROK_DESCRIPTOR.ownEnvKeys).toEqual(
      expect.arrayContaining(['XAI_API_KEY', 'GROK_HOME']),
    );
  });
});
