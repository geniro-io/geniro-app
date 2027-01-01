import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { environment } from '../../../environments';
import { CodexMachineLogin } from '../../agents/adapters/codex/codex-machine-login';
import type { AccountChanges } from '../../agents/services/account-changes.service';
import type { AccountSignIns } from '../../agents/services/account-sign-ins.service';
import type { AgentAdapterRegistry } from '../../agents/services/agent-adapter.registry';
import type { CliAuthService } from '../../auth/services/cli-auth.service';
import type { HomeStores } from '../../machine-sync/services/home-stores.service';
import { FakeGh } from '../__tests__/fake-gh';
import { type FakeOpenAi, fakeOpenAi } from '../__tests__/fake-openai';
import { GithubMachineLogin } from '../adapters/github-login';
import { MachineLogins } from './machine-logins.service';
import { UnendedSignIns } from './unended-sign-ins.service';

const was = { ...environment };
let openAi: FakeOpenAi;
let dataDir: string;
let secretsFile: string;
/** The owner's own sign-in on the server came to its end. */
let signedInThere: (agent: 'codex') => Promise<void>;

/** The server, as it is after each start: the record is read from its data folder. */
function startedServer(): MachineLogins {
  const codex = new CodexMachineLogin(
    { place: { secretsFile }, windowless: true },
    async () => null,
    () => undefined,
    { userDataDir: dataDir, ...openAi },
  );
  return new MachineLogins(
    {
      all: () => new Map([['codex', { machineLogin: () => codex }]]),
    } as unknown as AgentAdapterRegistry,
    {
      signedIn: vi.fn(),
      lapsedOn: vi.fn(),
      useGivenLogins: vi.fn(),
    } as unknown as AccountSignIns,
    { changed: vi.fn() } as unknown as AccountChanges,
    {
      onOwnSignIn: (told: typeof signedInThere) => {
        signedInThere = told;
      },
    } as unknown as CliAuthService,
    [
      new GithubMachineLogin(
        { place: { secretsFile }, windowless: true },
        new FakeGh().run,
        async () => null,
        '/nowhere',
      ),
    ],
    new UnendedSignIns(),
    { known: () => [], isLeft: () => false } as unknown as HomeStores,
  );
}

const grant = () => ({
  issuer: openAi.issuer,
  api: openAi.api,
  clientId: 'oaiapp_issued',
  accessToken: 'access-token-of-the-server',
  refreshToken: 'refresh-token-of-the-server',
  expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
});

const signIn = async (server: MachineLogins): Promise<void> => {
  const { term } = await server.here();
  await server.accept('codex', {
    term,
    from: '0f8fad5b-d9cb-469f-a165-70867728950e',
    grant: grant(),
  });
};

/** What the store file holds of the sign-in the Mac gave. */
const held = (): string | undefined =>
  (
    JSON.parse(readFileSync(secretsFile, 'utf8')) as Record<
      string,
      Record<string, string>
    >
  )['geniro.held-login']?.codex;

beforeEach(() => {
  dataDir = mkdtempSync(join(tmpdir(), 'unended-'));
  secretsFile = join(dataDir, 'secrets.json');
  Object.assign(environment, { windowless: true, userDataDir: dataDir });
  openAi = fakeOpenAi();
});
afterEach(() => {
  Object.assign(environment, was);
});

describe('a sign-in whose end the vendor did not confirm', () => {
  it('is erased, and recorded without a secret until the owner says so', async () => {
    const server = startedServer();
    await signIn(server);
    openAi.revokeStatus = 500;
    expect(await server.forgetAll()).toEqual({
      unconfirmed: ['codex'],
      left: [],
    });
    expect(held()).toBeUndefined();
    const recorded = await server.unendedHere();
    expect(recorded).toEqual([
      {
        id: 'codex',
        account: 'ChatGPT',
        vendor: 'OpenAI',
        endUrl: null,
        endWhere: expect.stringContaining('Sign in with ChatGPT'),
        at: expect.any(String),
      },
    ]);
    expect(
      readFileSync(join(dataDir, 'unended-sign-ins.json'), 'utf8'),
    ).not.toContain('token');

    const restarted = startedServer();
    expect(await restarted.unendedHere()).toEqual(recorded);
    await restarted.dismiss('codex');
    expect(await restarted.unendedHere()).toEqual([]);
  });

  it('is recorded when the owner’s own sign-in takes its place too, and told of when the last Mac goes', async () => {
    const server = startedServer();
    await server.onApplicationBootstrap();
    await signIn(server);
    openAi.revokeStatus = 500;
    await signedInThere('codex');
    expect(await server.unendedHere()).toMatchObject([{ id: 'codex' }]);
    expect(
      readFileSync(join(dataDir, 'unended-sign-ins.json'), 'utf8'),
    ).not.toContain('token');
    expect((await server.here()).logins).toContainEqual(
      expect.objectContaining({ id: 'codex', standing: 'own' }),
    );
    expect(await server.forgetAll()).toEqual({
      unconfirmed: ['codex'],
      left: [],
    });
  });

  it('is not recorded when the vendor ended the one an own sign-in replaced', async () => {
    const server = startedServer();
    await server.onApplicationBootstrap();
    await signIn(server);
    await signedInThere('codex');
    expect(await server.unendedHere()).toEqual([]);
  });

  it('is recorded by no sign-out the vendor confirmed', async () => {
    const server = startedServer();
    await signIn(server);
    await server.forgetAll();
    expect(await server.unendedHere()).toEqual([]);
  });

  it('is no longer told once a sign-in of its kind is taken anew', async () => {
    const server = startedServer();
    await signIn(server);
    openAi.revokeStatus = 500;
    await server.forgetAll();
    await signIn(server);
    expect(await server.unendedHere()).toEqual([]);
  });
});
