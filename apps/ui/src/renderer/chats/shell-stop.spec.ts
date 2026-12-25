import { describe, expect, it } from 'vitest';

import { stripMessageOf } from '../strip-failure';
import { refuseShellStop, shellStopFailure, shellStopText } from './shell-stop';

describe('shellStopFailure', () => {
  it('answers nothing when the command was stopped', async () => {
    await expect(
      shellStopFailure(
        () => Promise.resolve({ killed: true, reason: null }),
        'pnpm dev',
      ),
    ).resolves.toBeNull();
  });

  it('names the command and the daemon’s reason when it was not stopped', async () => {
    const failure = await shellStopFailure(
      () => Promise.resolve({ killed: false, reason: 'the process is gone' }),
      'pnpm dev',
    );

    expect(failure).not.toBeNull();
    expect(stripMessageOf(failure!).message).toBe(
      'pnpm dev: the process is gone',
    );
  });

  it('turns a failed request into a failure that names the command', async () => {
    const failure = await shellStopFailure(
      () => Promise.reject(new Error('daemon POST failed (503)')),
      'pnpm dev',
    );

    expect(failure).not.toBeNull();
    expect(shellStopText(failure!)).toContain('pnpm dev');
  });
});

describe('refuseShellStop', () => {
  it('throws the command and the daemon’s reason for the confirmation to show', async () => {
    const failure = await shellStopFailure(
      () => Promise.resolve({ killed: false, reason: 'stopped nothing' }),
      'pnpm dev',
    );

    expect(() => refuseShellStop(failure)).toThrow('pnpm dev: stopped nothing');
  });
});
