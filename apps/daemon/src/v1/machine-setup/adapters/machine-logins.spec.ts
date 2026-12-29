import { mkdtempSync, readFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { beforeEach, describe, expect, it } from 'vitest';

import { ClaudeMachineLogin } from '../../agents/adapters/claude/claude-machine-login';
import { CodexMachineLogin } from '../../agents/adapters/codex/codex-machine-login';
import { redactSecrets } from '../../diagnostics/utils/redact';
import type {
  MachineLogin,
  MachineLoginTools,
} from '../../machines/adapters/machine-login';
import { fakeOpenAi } from '../__tests__/fake-openai';
import { GithubMachineLogin } from './github-login';

const works = { now: null as boolean | null };
const gh = { signedIn: null as string | null, calls: [] as string[][] };

/** Every sign-in there is; a new one is added here and held to the same. */
const LOGINS: {
  name: string;
  /** What a process of the CLI must start with; a git host adds nothing. */
  launches: boolean;
  make: (tools: MachineLoginTools) => MachineLogin<unknown>;
  grant: unknown;
  secret: string;
}[] = [
  {
    name: 'claude',
    launches: true,
    make: (tools) =>
      new ClaudeMachineLogin(
        tools,
        async () => works.now,
        async () => undefined,
      ),
    grant: {
      token: 'claude-token-of-a-year',
      until: '2027-12-01T00:00:00.000Z',
    },
    secret: 'claude-token-of-a-year',
  },
  {
    name: 'codex',
    launches: true,
    make: (tools) =>
      new CodexMachineLogin(
        tools,
        async () => works.now,
        () => undefined,
        {
          userDataDir: '/data',
          ...fakeOpenAi(),
        },
      ),
    grant: {
      issuer: 'https://auth.openai.test',
      api: 'https://api.openai.test/v1',
      clientId: 'oaiapp_1',
      accessToken: 'codex-access-token',
      refreshToken: 'codex-refresh-token',
      expiresAt: '2026-12-29T12:00:00.000Z',
    },
    secret: 'codex-refresh-token',
  },
  {
    name: 'github',
    launches: false,
    make: (tools) =>
      new GithubMachineLogin(tools, async (args, stdin) => {
        gh.calls.push(args);
        if (args[1] === 'login') {
          gh.signedIn = stdin ?? null;
        }
        if (args[1] === 'logout') {
          gh.signedIn = null;
        }
        const code = args[1] === 'status' && gh.signedIn === null ? 1 : 0;
        return { code, stdout: '' };
      }),
    grant: { token: 'gho_token_of_the_mac', mark: 'abc' },
    secret: 'gho_token_of_the_mac',
  },
];

describe.each(LOGINS)(
  'the $name sign-in on a machine',
  ({ make, grant, secret, launches }) => {
    let folder: string;
    const secretsFile = (): string => join(folder, 'secrets.json');
    const on = (windowless: boolean): MachineLogin<unknown> =>
      make({ place: { secretsFile: secretsFile() }, windowless });

    beforeEach(() => {
      folder = mkdtempSync(join(tmpdir(), 'machine-login-'));
      works.now = null;
      gh.signedIn = null;
      gh.calls = [];
    });

    it('works by what the Mac gave, over a restart, until it is forgotten', async () => {
      const machine = on(true);
      expect((await machine.read()).standing).toBe('missing');
      await machine.accept(grant);
      const restarted = on(true);
      await restarted.load();
      expect((await restarted.read()).standing).toBe('held');
      expect(
        JSON.stringify(restarted.launch()) !==
          JSON.stringify(on(true).launch()),
      ).toBe(launches);

      await restarted.forget();
      const after = on(true);
      await after.load();
      expect((await after.read()).standing).toBe('missing');
      expect(after.launch()).toEqual(on(true).launch());
    });

    it('keeps it in a file of its owner alone and out of the log', async () => {
      await on(true).accept(grant);
      expect(statSync(secretsFile()).mode & 0o077).toBe(0);
      expect(redactSecrets(`it was ${secret}`)).not.toContain(secret);
    });

    it('changes nothing of how agents start on the Mac that gave it', async () => {
      await on(true).accept(grant);
      const mac = on(false);
      await mac.load();
      expect(mac.launch()).toEqual({ args: [], env: {} });
    });

    it('gives way to a sign-in of its owner there, and says when that one ended', async () => {
      const machine = on(true);
      await machine.accept(grant);
      await machine.ownedHere();
      expect(readFileSync(secretsFile(), 'utf8')).not.toContain(
        Buffer.from(secret).toString('base64url').slice(4, 20),
      );
      works.now = true;
      gh.signedIn = 'another';
      expect((await on(true).read()).standing).toBe('own');
      expect((await machine.read()).standing).toBe('own');
    });
  },
);

describe('the GitHub sign-in', () => {
  it('goes to gh through stdin and is kept nowhere else', async () => {
    const folder = mkdtempSync(join(tmpdir(), 'machine-login-'));
    const { make, grant, secret } = LOGINS[2]!;
    await make({
      place: { secretsFile: join(folder, 'secrets.json') },
      windowless: true,
    }).accept(grant);
    expect(gh.signedIn).toBe(secret);
    expect(gh.calls.flat()).not.toContain(secret);
    const kept = Object.values(
      JSON.parse(readFileSync(join(folder, 'secrets.json'), 'utf8'))[
        'geniro.held-login'
      ] as Record<string, string>,
    ).map((value) => Buffer.from(value, 'base64url').toString());
    expect(kept.join()).not.toContain(secret);
  });
});
