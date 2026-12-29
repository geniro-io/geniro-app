import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it, vi } from 'vitest';

import {
  ClaudeMachineLogin,
  type SetupTokenRunner,
} from './claude-machine-login';

const TOKEN = `sk-ant-oat01-${'aB3_-'.repeat(19)}`;
const DAY = 24 * 60 * 60_000;
const MACHINE = { id: 'm', geniroId: 'g' };

const printing =
  (...chunks: string[]): SetupTokenRunner =>
  async ({ onOutput }) => {
    chunks.forEach(onOutput);
  };

describe('ClaudeMachineLogin', () => {
  let now = Date.parse('2026-12-29T10:00:00Z');
  const login = (
    run: SetupTokenRunner,
    {
      windowless = false,
      folder = mkdtempSync(join(tmpdir(), 'claude-login-')),
    } = {},
  ): ClaudeMachineLogin =>
    new ClaudeMachineLogin(
      { place: { secretsFile: join(folder, 'secrets.json') }, windowless },
      async () => null,
      run,
      () => now,
    );
  const ask = (renew = false) => ({
    signal: new AbortController().signal,
    renew,
    open: async () => undefined,
    show: () => undefined,
  });

  it('reads the token off a screen the CLI repaints only where it changed', async () => {
    const before = 'x'.repeat(13) + TOKEN[13] + 'x'.repeat(TOKEN.length - 14);
    const mac = login(
      printing(
        `\u001b[2J\u001b[5;1H${before}`,
        // The letter that already stands there is passed over, not written.
        `\u001b[5;1H${TOKEN.slice(0, 13)}\u001b[1C${TOKEN.slice(14, 60)}`,
        TOKEN.slice(60),
        '\r\n\u001b[7;1HStore this token securely.',
      ),
    );
    expect((await mac.grant(MACHINE, ask())).token).toBe(TOKEN);
  });

  it('keeps one token for every server and asks again when the year is over', async () => {
    const run = vi.fn(printing(TOKEN));
    const mac = login(run);
    const first = await mac.grant(MACHINE, ask());
    expect(await mac.grant(MACHINE, ask())).toEqual(first);
    expect(run).toHaveBeenCalledOnce();
    now += 366 * DAY;
    expect(await mac.offer()).toMatchObject({ kind: 'ask' });
  });

  it('keeps the token it has when a renewal is given up', async () => {
    const run = vi.fn(printing(TOKEN));
    const mac = login(run);
    await mac.grant(MACHINE, ask());
    run.mockImplementation(printing('Sign-in cancelled'));
    await expect(mac.grant(MACHINE, ask(true))).rejects.toThrow('not finished');
    expect(await mac.offer()).toMatchObject({ kind: 'ready' });
  });

  it('gives out no token a server was refused with', async () => {
    const mac = login(printing(TOKEN));
    await mac.grant(MACHINE, ask());
    const { mark } = (await mac.offer()) as { mark: string };
    await mac.refused('another');
    expect(await mac.offer()).toMatchObject({ kind: 'ready' });
    await mac.refused(mark);
    expect(await mac.offer()).toMatchObject({ kind: 'ask' });
  });
});
