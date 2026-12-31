import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { z } from 'zod';

import { environment } from '../../../environments';
import type { AccountChanges } from '../../agents/services/account-changes.service';
import type { AccountSignIns } from '../../agents/services/account-sign-ins.service';
import type { AgentAdapterRegistry } from '../../agents/services/agent-adapter.registry';
import type { CliAuthService } from '../../auth/services/cli-auth.service';
import {
  MachineLogin,
  markOfSecret,
} from '../../machines/adapters/machine-login';
import { FakeGh } from '../__tests__/fake-gh';
import { GithubMachineLogin } from '../adapters/github-login';
import { MachineLogins } from './machine-logins.service';
import type { UnendedSignIns } from './unended-sign-ins.service';

const TOKEN = 'gho_ann_token_of_the_mac';
const grant = { token: TOKEN, mark: markOfSecret(TOKEN), user: 'ann' };
const was = environment.windowless;
let gh: FakeGh;
let server: MachineLogins;
let other: OtherLogin;

/** A second sign-in, so that one is still being erased when another is given. */
class OtherLogin extends MachineLogin<{ word: string }> {
  readonly id = 'claude';
  readonly title = 'Claude';
  readonly lacks = null;
  readonly vendor = {
    account: 'Claude',
    vendor: 'Anthropic',
    endUrl: null,
    endWhere: 'in its settings',
  };
  protected readonly grantSchema = z.object({ word: z.string() });

  constructor(secretsFile: string) {
    super({ place: { secretsFile }, windowless: true }, async () => null);
  }

  offer = async () => ({ kind: 'ready' as const, mark: null, until: null });
  grant = async () => ({ word: 'unused' });
  protected markOf = ({ word }: { word: string }) => word;
}

beforeEach(() => {
  Object.assign(environment, { windowless: true });
  gh = new FakeGh();
  const secrets = () =>
    join(mkdtempSync(join(tmpdir(), 'machine-logins-')), 'secrets.json');
  other = new OtherLogin(secrets());
  server = new MachineLogins(
    {
      all: () => new Map([['claude', { machineLogin: () => other }]]),
    } as unknown as AgentAdapterRegistry,
    { signedIn: vi.fn(), lapsedOn: vi.fn() } as unknown as AccountSignIns,
    { changed: vi.fn() } as unknown as AccountChanges,
    {} as CliAuthService,
    new GithubMachineLogin(
      { place: { secretsFile: secrets() }, windowless: true },
      gh.run,
      async () => null,
    ),
    {
      add: vi.fn(),
      remove: vi.fn(),
      read: () => [],
    } as unknown as UnendedSignIns,
  );
});
afterEach(() => {
  Object.assign(environment, { windowless: was });
});

it('refuses what was on its way when everything was taken back, and takes what is given anew', async () => {
  const { term } = await server.here();
  await server.accept('github', { term, grant });
  expect(await server.forgetAll()).toEqual({ unconfirmed: [], left: [] });
  await expect(server.accept('github', { term, grant })).rejects.toMatchObject({
    code: 'LOGIN_NOT_ASKED_FOR',
  });
  expect(gh.accounts).toEqual([]);

  const next = await server.here();
  await server.accept('github', { term: next.term, grant });
  expect(gh.accounts).toHaveLength(1);
});

it('waits for a sign-in it is taking in the moment it is told to forget all', async () => {
  const { term } = await server.here();
  let forgotten: Promise<unknown> | null = null;
  gh.after = async (command) => {
    if (command === 'login') {
      forgotten = server.forgetAll();
    }
  };
  await server.accept('github', { term, grant });
  await forgotten;
  expect(gh.accounts).toEqual([]);
});

it('names what it could not erase', async () => {
  const { term } = await server.here();
  await server.accept('github', { term, grant });
  gh.broken.add('logout');
  expect(await server.forgetAll()).toEqual({
    unconfirmed: [],
    left: ['GitHub'],
  });
  gh.broken.clear();
  expect(await server.forgetAll()).toEqual({ unconfirmed: [], left: [] });
  expect(gh.accounts).toEqual([]);
});

it('keeps a sign-in given by a Mac that came while the last one’s were being erased', async () => {
  const { term } = await server.here();
  await server.accept('github', { term, grant });
  let given: Promise<void> | null = null;
  gh.after = async (command) => {
    if (command === 'logout') {
      // `here()` waits behind the erase under way, so the term is read as it stands.
      const { term: next } = server as unknown as { term: string };
      given = server.accept('claude', {
        term: next,
        grant: { word: 'from-the-new-mac' },
      });
    }
  };
  await server.forgetAll();
  await given;
  expect(other.grantHeld()).toEqual({ word: 'from-the-new-mac' });
});
