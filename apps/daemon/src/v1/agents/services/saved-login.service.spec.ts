import { describe, expect, it, vi } from 'vitest';

import type { AgentKind } from '../../runs/runs.types';
import type { ManagedCommandResult } from '../utils/managed-command';
import { AccountSignIns } from './account-sign-ins.service';
import type { AgentAdapterRegistry } from './agent-adapter.registry';
import { SavedLoginService } from './saved-login.service';

function result(partial: Partial<ManagedCommandResult>): ManagedCommandResult {
  return { code: 0, stdout: '', stderr: '', timedOut: false, ...partial };
}

const UNANSWERED = result({ code: null, timedOut: true });

function harness(first: ManagedCommandResult) {
  let answer = first;
  const signIns = new AccountSignIns();
  const run = vi.fn(
    (_command: { label: string; args: string[]; timeoutMs: number }) =>
      Promise.resolve(answer),
  );
  const adapters = {
    for: (kind: AgentKind) => ({
      savedLoginItem: (configDir: string | null) =>
        kind === 'claude'
          ? { service: `login${configDir ?? ''}`, account: 'someone' }
          : null,
    }),
  } as unknown as AgentAdapterRegistry;
  const service = new SavedLoginService(signIns, adapters, run);
  service.onModuleInit();
  return {
    signIns,
    service,
    run,
    answerWith: (next: ManagedCommandResult) => {
      answer = next;
    },
  };
}

const settled = (): Promise<void> =>
  new Promise((resolve) => {
    setImmediate(resolve);
  });

describe('SavedLoginService', () => {
  it('asks about an account a turn was refused on, and says macOS refused its login', async () => {
    const { signIns, run } = harness(UNANSWERED);
    const changed = vi.fn();
    signIns.onChanged(changed);

    signIns.lapsedOn('claude', '/cfg/work');
    await settled();
    signIns.lapsedOn('codex', null);
    await settled();

    expect(signIns.isUnreadable('claude', '/cfg/work')).toBe(true);
    expect(signIns.isUnreadable('codex', null)).toBe(false);
    expect(run).toHaveBeenCalledTimes(1);
    expect(run.mock.calls[0]?.[0].args).toEqual([
      'find-generic-password',
      '-a',
      'someone',
      '-w',
      '-s',
      'login/cfg/work',
    ]);
    expect(changed).toHaveBeenCalledTimes(3);
  });

  it.each([
    ['holds the login', result({})],
    ['holds no login', result({ code: 44 })],
    ['cannot be asked', result({ code: null, spawnError: 'ENOENT' })],
  ])('leaves an account signed out when the Keychain %s', async (_, answer) => {
    const { signIns } = harness(answer);
    signIns.lapsedOn('claude', null);
    await settled();

    expect(signIns.isSignedOut('claude', null)).toBe(true);
    expect(signIns.isUnreadable('claude', null)).toBe(false);
  });

  it('takes the account back as signed in once a check finds its login handed over again', async () => {
    const { signIns, service, answerWith } = harness(result({ code: 36 }));
    const heard = vi.fn();
    signIns.onSignedIn(heard);
    signIns.lapsedOn('claude', null);
    await settled();
    await expect(service.recheck('claude', null)).resolves.toBe(true);
    expect(signIns.isSignedOut('claude', null)).toBe(true);

    answerWith(result({}));
    await expect(service.recheck('claude', null)).resolves.toBe(false);

    expect(signIns.isSignedOut('claude', null)).toBe(false);
    expect(heard).toHaveBeenCalledWith('claude', null);
  });

  it('shares one check between everyone who asks while it runs', async () => {
    const { service, run } = harness(UNANSWERED);

    await expect(
      Promise.all([
        service.recheck('claude', null),
        service.recheck('claude', null),
        service.recheck('claude', '/cfg/work'),
      ]),
    ).resolves.toEqual([true, true, true]);
    expect(run).toHaveBeenCalledTimes(2);

    await service.recheck('claude', null);
    expect(run).toHaveBeenCalledTimes(3);
  });

  it('asks again on every refused turn, and drops a reason that no longer holds', async () => {
    const { signIns, run, answerWith } = harness(UNANSWERED);
    signIns.lapsedOn('claude', null);
    await settled();
    expect(signIns.isUnreadable('claude', null)).toBe(true);

    answerWith(result({ code: 44 }));
    signIns.lapsedOn('claude', null);
    await expect(signIns.isUnreadableNow('claude', null)).resolves.toBe(false);

    expect(run).toHaveBeenCalledTimes(2);
    expect(signIns.isSignedOut('claude', null)).toBe(true);
  });

  it('does not call an account signed in on a saved login its CLI has just turned down', async () => {
    const { signIns, answerWith } = harness(UNANSWERED);
    signIns.lapsedOn('claude', null);
    await settled();

    answerWith(result({}));
    signIns.lapsedOn('claude', null);
    await settled();

    expect(signIns.isSignedOut('claude', null)).toBe(true);
    expect(signIns.isUnreadable('claude', null)).toBe(false);
  });

  it('reads a login gone from the Keychain since as a sign-out on Re-check, not a sign-in', async () => {
    const { signIns, service, answerWith } = harness(result({ code: 36 }));
    signIns.lapsedOn('claude', null);
    await settled();

    answerWith(result({ code: 44 }));
    await expect(service.recheck('claude', null)).resolves.toBe(false);

    expect(signIns.isSignedOut('claude', null)).toBe(true);
  });
});
