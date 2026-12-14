import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  type AccountLogin,
  AccountSignIns,
  awaitsSignIn,
  FIRST_READING_WAIT_MS,
} from './account-sign-ins.service';

const NOW = 1_000_000;

function read(
  signIns: AccountSignIns,
  at: number,
  logins: Record<string, AccountLogin>,
): void {
  signIns.readAccounts(
    Object.entries(logins).map(([dir, login]) => ({
      agent: 'claude',
      configDir: dir === '' ? null : dir,
      login,
    })),
    at,
  );
}

describe('AccountSignIns', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('holds an account a turn found signed out until a turn on it completes', () => {
    const signIns = new AccountSignIns();
    signIns.lapsedOn('claude', '/cfg/work');

    expect(signIns.signedOut()).toEqual([
      { agent: 'claude', configDir: '/cfg/work' },
    ]);
    expect(signIns.isSignedOut('claude', '/cfg/work')).toBe(true);
    expect(signIns.isSignedOut('claude', null)).toBe(false);

    signIns.workedOn('claude', '/cfg/work');
    expect(signIns.signedOut()).toEqual([]);
  });

  it('reads one account under the spellings of one folder', () => {
    const signIns = new AccountSignIns();
    signIns.lapsedOn('codex', '/cfg/work/');

    expect(signIns.isSignedOut('codex', '/cfg/work')).toBe(true);
  });

  it('clears an account by a sign-in geniro ran, whichever way it was learned', () => {
    const signIns = new AccountSignIns();
    const heard = vi.fn();
    signIns.onSignedIn(heard);
    signIns.lapsedOn('claude', null);
    read(signIns, Date.now(), { '/c': 'signed-out' });

    signIns.signedIn('claude', null);
    signIns.signedIn('claude', '/c');

    expect(signIns.signedOut()).toEqual([]);
    expect(heard).toHaveBeenCalledTimes(2);
  });

  it('forgets what a reading found once a later one no longer names it, and keeps what it could not tell', () => {
    const signIns = new AccountSignIns();
    read(signIns, NOW, { '': 'signed-out', '/x': 'signed-out' });
    read(signIns, NOW + 1, { '/x': 'unknown' });

    expect(signIns.signedOut()).toEqual([{ agent: 'claude', configDir: '/x' }]);
  });

  it('announces a change only when a reason, or what the queue may do, moved', () => {
    const signIns = new AccountSignIns();
    read(signIns, NOW, {});
    const changed = vi.fn();
    const stop = signIns.onChanged(changed);

    signIns.lapsedOn('claude', null);
    signIns.lapsedOn('claude', null);
    signIns.workedOn('codex', null);
    expect(changed).toHaveBeenCalledTimes(1);

    read(signIns, Date.now() + 1, { '': 'unreadable' });
    read(signIns, Date.now() + 2, { '': 'unreadable' });
    expect(changed).toHaveBeenCalledTimes(2);

    stop();
    signIns.workedOn('claude', null);
    expect(changed).toHaveBeenCalledTimes(2);
  });

  it('takes the newest reason, in either direction', () => {
    const signIns = new AccountSignIns();
    read(signIns, NOW, { '': 'unreadable' });
    expect(signIns.isUnreadable('claude', null)).toBe(true);

    read(signIns, NOW + 1, { '': 'signed-out' });
    expect(signIns.isSignedOut('claude', null)).toBe(true);
    expect(signIns.isUnreadable('claude', null)).toBe(false);

    read(signIns, NOW + 2, { '': 'unreadable' });
    expect(signIns.isUnreadable('claude', null)).toBe(true);
  });

  it('frees an account a turn was refused on once a later reading finds it signed in, as a sign-in does', async () => {
    const signIns = new AccountSignIns();
    const heard = vi.fn();
    signIns.onSignedIn(heard);
    signIns.lapsedOn('claude', null);
    signIns.noteSavedLogin('claude', null, 'refused', { at: Date.now() });

    read(signIns, Date.now() - 1_000, { '': 'signed-in' });
    await expect(signIns.holdOf('claude', null)).resolves.toBe('unreadable');
    expect(heard).not.toHaveBeenCalled();

    read(signIns, Date.now() + 1, { '': 'signed-in' });
    await expect(signIns.holdOf('claude', null)).resolves.toBeNull();
    expect(heard).toHaveBeenCalledWith('claude', null);
  });

  it('tells the end of a sign-in from what was learned of the account since', () => {
    vi.useFakeTimers({ now: NOW });
    const signIns = new AccountSignIns();
    const overtaken = (since: number) =>
      signIns.overtaken('claude', null, since);
    read(signIns, NOW - 10, { '': 'signed-in' });
    expect(overtaken(NOW - 20)).toBeNull();

    signIns.lapsedOn('claude', null);
    expect(overtaken(NOW)).toBeNull();

    read(signIns, NOW + 5, { '': 'unreadable' });
    expect(overtaken(NOW)).toBe('keychain');
    expect(overtaken(NOW + 50)).toBe('keychain');

    read(signIns, NOW + 10, { '': 'signed-in' });
    read(signIns, NOW + 20, { '': 'signed-in' });
    expect(overtaken(NOW)).toBe('signed-in');
    expect(overtaken(NOW + 15)).toBeNull();
  });

  it('answers for each account asked, newest evidence first, whatever the reading said', () => {
    const signIns = new AccountSignIns();
    signIns.lapsedOn('claude', null);
    read(signIns, Date.now() - 1_000, { '': 'signed-in', '/b': 'signed-in' });

    expect(
      signIns.knownOf([
        { agent: 'claude', configDir: null },
        { agent: 'claude', configDir: '/b' },
        { agent: 'codex', configDir: null },
      ]),
    ).toEqual([
      { agent: 'claude', configDir: null, login: 'signed-out' },
      { agent: 'claude', configDir: '/b', login: 'signed-in' },
      { agent: 'codex', configDir: null, login: 'unknown' },
    ]);
  });

  it('stops believing a reading of an account whose next turn was refused all the same', async () => {
    vi.useFakeTimers({ now: NOW });
    const signIns = new AccountSignIns();
    signIns.lapsedOn('claude', null);
    vi.setSystemTime(NOW + 10);
    read(signIns, NOW + 5, { '': 'signed-in' });
    await expect(signIns.holdOf('claude', null)).resolves.toBeNull();

    signIns.lapsedOn('claude', null);
    read(signIns, NOW + 20, { '': 'signed-in' });
    await expect(signIns.holdOf('claude', null)).resolves.toBe('signed-out');

    signIns.workedOn('claude', null);
    signIns.lapsedOn('claude', null);
    read(signIns, NOW + 30, { '': 'signed-in' });
    await expect(signIns.holdOf('claude', null)).resolves.toBeNull();
  });

  it('calls no account working before the first reading after a start', async () => {
    const signIns = new AccountSignIns();
    const changed = vi.fn();
    signIns.onChanged(changed);
    await expect(signIns.holdOf('claude', null)).resolves.toBe('unread');

    read(signIns, NOW, {
      '': 'unreadable',
      '/b': 'unknown',
      '/c': 'signed-in',
    });

    expect(changed).toHaveBeenCalledTimes(1);
    await expect(signIns.holdOf('claude', null)).resolves.toBe('unreadable');
    await expect(signIns.holdOf('claude', '/b')).resolves.toBeNull();
    await expect(signIns.holdOf('claude', '/c')).resolves.toBeNull();
  });

  it('frees an unread account a turn has just completed on', async () => {
    const signIns = new AccountSignIns();
    const changed = vi.fn();
    signIns.onChanged(changed);

    signIns.workedOn('claude', null);

    expect(changed).toHaveBeenCalledTimes(1);
    await expect(signIns.holdOf('claude', null)).resolves.toBeNull();
  });

  it('asks macOS about an account the reading does not name, once', async () => {
    const signIns = new AccountSignIns();
    const learn = vi.fn((agent: 'claude', configDir: string | null) => {
      signIns.noteSavedLogin(
        agent,
        configDir,
        configDir === '/refused' ? 'refused' : 'given',
        { at: Date.now() },
      );
      return Promise.resolve();
    });
    signIns.useSavedLogins({
      learn: learn,
      settled: () => Promise.resolve(),
    });
    read(signIns, NOW, {});

    await expect(signIns.holdOf('claude', '/refused')).resolves.toBe(
      'unreadable',
    );
    await expect(signIns.holdOf('claude', '/given')).resolves.toBeNull();
    await expect(signIns.holdOf('claude', '/given')).resolves.toBeNull();
    expect(learn).toHaveBeenCalledTimes(2);
  });

  it('stops waiting for a first reading that never comes, and says so', async () => {
    vi.useFakeTimers();
    const signIns = new AccountSignIns();
    const changed = vi.fn();
    signIns.onChanged(changed);
    signIns.onApplicationBootstrap();

    await vi.advanceTimersByTimeAsync(FIRST_READING_WAIT_MS - 1);
    await expect(signIns.holdOf('claude', null)).resolves.toBe('unread');
    await vi.advanceTimersByTimeAsync(1);

    expect(changed).toHaveBeenCalledTimes(1);
    await expect(signIns.holdOf('claude', null)).resolves.toBeNull();
    signIns.onModuleDestroy();
  });
});

describe('awaitsSignIn', () => {
  it('names the agent and what the message waits for', () => {
    expect(awaitsSignIn('signed-out', 'Claude Code').message).toContain(
      'Claude Code is not signed in',
    );
    expect(awaitsSignIn('unreadable', 'Claude Code').message).toContain(
      "macOS didn't give Claude Code its saved sign-in (Keychain).",
    );
    expect(awaitsSignIn('unreadable', 'Claude Code').message).toContain(
      'once you press Re-check',
    );
    expect(awaitsSignIn('unread', 'Claude Code').message).not.toContain(
      'not signed in',
    );
  });
});
