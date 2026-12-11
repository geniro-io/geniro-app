import { describe, expect, it, vi } from 'vitest';

import { AccountSignIns } from './account-sign-ins.service';

describe('AccountSignIns', () => {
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
    signIns.probedAccounts([{ agent: 'cursor-agent', configDir: '/c' }], []);

    signIns.signedIn('claude', null);
    signIns.signedIn('cursor-agent', '/c');

    expect(signIns.signedOut()).toEqual([]);
    expect(heard).toHaveBeenCalledTimes(2);
  });

  it('replaces the window reading, keeping only what it could not ask', () => {
    const signIns = new AccountSignIns();
    signIns.probedAccounts(
      [
        { agent: 'claude', configDir: null },
        { agent: 'codex', configDir: '/x' },
      ],
      [],
    );
    signIns.probedAccounts([], [{ agent: 'codex', configDir: '/x' }]);

    expect(signIns.signedOut()).toEqual([{ agent: 'codex', configDir: '/x' }]);
  });

  it('announces a change only when the set of signed-out accounts moved', () => {
    const signIns = new AccountSignIns();
    const changed = vi.fn();
    const stop = signIns.onChanged(changed);

    signIns.lapsedOn('claude', null);
    signIns.lapsedOn('claude', null);
    signIns.workedOn('codex', null);
    signIns.probedAccounts([{ agent: 'grok', configDir: null }], []);
    signIns.probedAccounts([{ agent: 'grok', configDir: null }], []);
    expect(changed).toHaveBeenCalledTimes(2);

    stop();
    signIns.workedOn('claude', null);
    expect(changed).toHaveBeenCalledTimes(2);
  });
});
