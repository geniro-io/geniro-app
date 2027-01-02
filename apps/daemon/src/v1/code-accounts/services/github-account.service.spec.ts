import { execFile, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';

import {
  defineConfig,
  MikroORM,
  UnderscoreNamingStrategy,
} from '@mikro-orm/sqlite';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { GENIRO_ORM_RUNTIME } from '../../../db/sqlite.driver';
import type * as environments from '../../../environments';
import { tempDir } from '../../agents/__tests__/temp-dir';
import { PullRequestFollowDao } from '../../agents/dao/pull-request-follow.dao';
import { RunDao } from '../../agents/dao/run.dao';
import {
  CodeAccountService,
  LOGIN_UNKNOWN,
} from '../../agents/services/code-account.service';
import {
  codeAccountEnv,
  codeAccountFiles,
} from '../../agents/utils/code-account-env';
import { ProjectDao } from '../../projects/dao/project.dao';
import { Project } from '../../projects/entity/project.entity';
import type { ProjectRootsService } from '../../projects/services/project-roots.service';
import { ProjectScopeService } from '../../projects/services/project-scope.service';
import type { ProjectsService } from '../../projects/services/projects.service';
import { PullRequestFollow } from '../../runs/entity/pull-request-follow.entity';
import { Run } from '../../runs/entity/run.entity';
import { TaskDao } from '../../tasks/dao/task.dao';
import { Task } from '../../tasks/entity/task.entity';
import { fakeTools, type ToolCall } from '../__tests__/fake-tools';
import { CodeAccountsService } from './code-accounts.service';
import { GithubAccountService } from './github-account.service';

const data = vi.hoisted(() => ({ dir: '', windowless: false }));
vi.mock('../../../environments', async (importOriginal) => {
  const actual = await importOriginal<typeof environments>();
  return {
    ...actual,
    environment: {
      ...actual.environment,
      get userDataDir() {
        return data.dir;
      },
      get windowless() {
        return data.windowless;
      },
    },
  };
});

const PR_URL = 'https://github.com/Acme/storefront/pull/12';

let orm: MikroORM;
/** The accounts `gh` holds a token for in the Keychain, and in the user's own settings file. */
let signedIn: Set<string>;
let inFile: Set<string>;
let version: string;
let ghPath: string | null;
/** Which questions about a token `gh` leaves unanswered: of the Keychain alone, or of the user's own settings. */
let unanswered: 'keychain' | 'settings' | null;
/** How long `gh` waited for the Keychain before it said there is no token. */
let gaveUpAfterMs: number | null;
/** A `gh` from before tokens were renewed. */
let oldFlags: boolean;
/** The account `gh` works as by its own settings. */
let active: string | null;
let calls: ToolCall[];
let service: GithubAccountService;
let listing: CodeAccountsService;
let accounts: CodeAccountService;
/** What a project asks before it keeps an account. */
let checkChoice: (login: string) => Promise<void>;

beforeEach(async () => {
  data.dir = tempDir('code-accounts-');
  signedIn = new Set(['alex-rivera', 'arivera-acme']);
  inFile = new Set();
  version = 'gh version 2.108.0 (2026-12-16)';
  ghPath = '/opt/tools/gh';
  oldFlags = false;
  active = null;
  data.windowless = false;
  unanswered = null;
  gaveUpAfterMs = null;
  orm = await MikroORM.init(
    defineConfig({
      ...GENIRO_ORM_RUNTIME,
      dbName: ':memory:',
      entities: [Project, Task, Run, PullRequestFollow],
      ignoreUndefinedInQuery: true,
      allowGlobalContext: true,
      namingStrategy: UnderscoreNamingStrategy,
      discovery: { checkDuplicateFieldNames: false },
    }),
  );
  await orm.schema.create();
  const { em } = orm;
  const fake = fakeTools(
    ({ line }) => (line === '--version' ? { stdout: version } : undefined),
    ({ line }) =>
      line === 'config get -h github.com user'
        ? active === null
          ? { code: 1 }
          : { stdout: `${active}\n` }
        : undefined,
    ({ line, env }) => {
      const login = /^auth token --hostname github\.com --user (\S+)/u.exec(
        line,
      )?.[1];
      if (login === undefined) {
        return undefined;
      }
      if (
        unanswered ===
        (env?.GH_CONFIG_DIR === undefined ? 'settings' : 'keychain')
      ) {
        return { code: null, timedOut: true };
      }
      if (oldFlags && line.endsWith('--no-refresh')) {
        return { code: 1, stderr: 'unknown flag: --no-refresh' };
      }
      if (gaveUpAfterMs !== null) {
        vi.setSystemTime(Date.now() + gaveUpAfterMs);
      }
      const found =
        gaveUpAfterMs === null &&
        (signedIn.has(login) ||
          (env?.GH_CONFIG_DIR === undefined && inFile.has(login)));
      return found
        ? {}
        : {
            code: 1,
            stderr: `no oauth token found for github.com account ${login}`,
          };
    },
    ({ tool, line }) =>
      line.startsWith('auth status')
        ? tool === 'gh'
          ? {
              stdout: [...signedIn, ...inFile]
                .map(
                  (login) =>
                    `  ✓ Logged in to github.com account ${login} (keyring)\n`,
                )
                .join(''),
            }
          : { code: 1, stderr: 'No GitLab instances have been authenticated' }
        : undefined,
    ({ line, env }) =>
      line.startsWith('api repos/acme/')
        ? env?.GH_CONFIG_DIR?.endsWith('arivera-acme')
          ? { stdout: 'true\n' }
          : { code: 1, stderr: 'gh: Not Found (HTTP 404)' }
        : undefined,
    ({ line }) =>
      line.startsWith('api repos/odd/') ? { stdout: '\n' } : undefined,
    ({ line }) =>
      line.startsWith('api repos/')
        ? { code: 1, stderr: 'error connecting to api.github.com' }
        : undefined,
  );
  vi.spyOn(fake.tools, 'find').mockImplementation(() => ghPath);
  ({ calls } = fake);
  accounts = new CodeAccountService(
    em,
    new RunDao(em),
    new ProjectScopeService(em, new TaskDao(em), new ProjectDao(em), {
      rootsOf: async (cwds: string[]) => new Map(cwds.map((cwd) => [cwd, cwd])),
    } as unknown as ProjectRootsService),
    new PullRequestFollowDao(em),
  );
  service = new GithubAccountService(
    em,
    new ProjectDao(em),
    fake.tools,
    accounts,
    {
      useAccountCheck: (check: typeof checkChoice) => {
        checkChoice = check;
      },
    } as unknown as ProjectsService,
  );
  service.onModuleInit();
  listing = new CodeAccountsService(fake.tools, service, accounts);
});

afterEach(async () => {
  await orm.close(true);
});

async function projectWith(
  id: string,
  githubAccount: string | null,
): Promise<string> {
  const em = orm.em.fork();
  em.persist(
    Object.assign(new Project(), {
      id,
      name: id,
      folder: `/repo/${id}`,
      githubAccount,
    }),
  );
  em.persist(
    Object.assign(new Run(), {
      id: `run-${id}`,
      agentKind: 'claude',
      cwd: `/repo/${id}`,
      projectId: id,
      projectSource: 'folder',
      status: 'running',
      title: id,
    }),
  );
  await em.flush();
  return `run-${id}`;
}

async function choose(projectId: string, login: string | null): Promise<void> {
  await orm.em
    .fork()
    .nativeUpdate(Project, { id: projectId }, { githubAccount: login });
}

const hostsOf = (env: Record<string, string>): string =>
  readFileSync(join(env.GH_CONFIG_DIR ?? '', 'hosts.yml'), 'utf8');

const STAND_IN = 'signed-out';

/**
 * Whose token `gh` sends when it is run past the account's own `gh`, in the
 * order `gh` looks for one (`AuthConfig.ActiveToken` of cli/cli): its settings
 * for the host, the account's in the Keychain, since 2.103 its settings for
 * the account, and then the Keychain's for the host, the active account's.
 */
function sentPast(env: Record<string, string>, active: string): string {
  const hosts = hostsOf(env);
  const user = /^ {4}user: (.+)$/mu.exec(hosts)?.[1] ?? '';
  const forAccount = /^ {12}oauth_token: (.+)$/mu.exec(hosts)?.[1];
  return (
    /^ {4}oauth_token: (.+)$/mu.exec(hosts)?.[1] ??
    (signedIn.has(user) ? user : undefined) ??
    (Number(/version 2\.(\d+)/u.exec(version)?.[1]) >= 103
      ? forAccount
      : undefined) ??
    active
  );
}

describe('which account an agent of a project acts as', () => {
  it('gives two projects at work at once each their own account', async () => {
    const [work, own] = await Promise.all([
      projectWith('storefront', 'arivera-acme'),
      projectWith('blog', 'alex-rivera'),
    ]);
    const [workEnv, ownEnv] = await Promise.all([
      accounts.envOfRun(work),
      accounts.envOfRun(own),
    ]);
    expect(hostsOf(workEnv)).toContain('user: arivera-acme');
    expect(hostsOf(ownEnv)).toContain('user: alex-rivera');
    expect(workEnv).toMatchObject({ GH_TOKEN: '', GITHUB_TOKEN: '' });
  });

  it('changes nothing of the env while no account is chosen, whatever gh holds', async () => {
    const run = await projectWith('storefront', null);
    expect(await accounts.envOfRun(run)).toEqual({});
    signedIn.add('third-account');
    version = '';
    expect(await accounts.envOfRun(run)).toEqual({});
    expect(calls).toEqual([]);
  });

  it('uses the account chosen in Settings where a project has none of its own, and in a chat of no project', async () => {
    const own = await projectWith('storefront', 'arivera-acme');
    const same = await projectWith('blog', null);
    await service.setDefaultLogin('alex-rivera');
    expect((await accounts.ofRun(own))?.login).toBe('arivera-acme');
    expect((await accounts.ofRun(same))?.login).toBe('alex-rivera');
    expect((await accounts.ofProject(null))?.login).toBe('alex-rivera');
    await service.setDefaultLogin(null);
    expect(await accounts.ofRun(same)).toBeNull();
  });

  it('works on a server as the account gh is signed in to there, and is refused as any other', async () => {
    data.windowless = true;
    signedIn.clear();
    inFile = new Set(['alex-rivera', 'arivera-acme']);
    active = 'Alex-Rivera';
    const own = await projectWith('blog', 'alex-rivera');
    const work = await projectWith('storefront', 'arivera-acme');
    expect(await accounts.envOfRun(own)).toEqual({});
    expect(await accounts.isUsable('alex-rivera')).toBe(true);
    expect(hostsOf(await accounts.envOfRun(work))).toContain(
      'oauth_token: signed-out',
    );
    expect((await accounts.ofRun(work))?.problem).toContain(
      'run gh auth login on the server as arivera-acme',
    );
    expect(await accounts.isUsable('arivera-acme')).toBe(false);

    data.windowless = false;
    expect((await accounts.ofRun(own))?.problem).toContain('Keychain');
  });

  it('takes a new choice at the next start', async () => {
    const run = await projectWith('storefront', 'arivera-acme');
    await accounts.ofRun(run);
    await choose('storefront', 'alex-rivera');
    expect((await accounts.ofRun(run))?.login).toBe('alex-rivera');
  });

  it('runs what a turn starts itself as the account the turn was started as, whatever is chosen meanwhile', async () => {
    const run = await projectWith('storefront', 'arivera-acme');
    await accounts.startTurn(run, 'agent');
    await choose('storefront', 'alex-rivera');
    expect(hostsOf(await accounts.envOfTurn(run, 'agent'))).toContain(
      'user: arivera-acme',
    );
    const [row] = await orm.em.fork().find(Run, { id: run });
    expect(await accounts.loginOfWork(row!)).toBe('arivera-acme');
    expect(hostsOf(await accounts.envOfTurn(run, null))).toContain(
      'user: alex-rivera',
    );

    await accounts.startTurn(run, 'agent');
    expect(hostsOf(await accounts.envOfTurn(run, 'agent'))).toContain(
      'user: alex-rivera',
    );
  });

  it('prepares a card’s own copy as the card’s project, in a folder of another one too', async () => {
    await projectWith('storefront', 'arivera-acme');
    await projectWith('blog', 'alex-rivera');
    const em = orm.em.fork();
    em.persist(
      Object.assign(new Task(), {
        id: 'card',
        projectId: 'storefront',
        number: 1,
        title: 'Card',
        position: 1,
      }),
    );
    await em.flush();
    expect(await accounts.loginOfFolder('/repo/blog', { taskId: 'card' })).toBe(
      'arivera-acme',
    );
    expect(
      await accounts.loginOfFolder('/repo/blog', { projectId: 'storefront' }),
    ).toBe('arivera-acme');
    expect(await accounts.loginOfFolder('/repo/blog')).toBe('alex-rivera');
  });

  it.each([{ taskId: 'gone' }, { projectId: 'gone' }])(
    'names no account for a copy whose %j is gone, rather than guess by the folder',
    async (owner) => {
      await projectWith('blog', 'alex-rivera');
      expect(await accounts.loginOfFolder('/repo/blog', owner)).toBe(
        LOGIN_UNKNOWN,
      );
      expect(
        await listing.resolve({
          kind: 'folder',
          folder: '/repo/blog',
          ...owner,
        }),
      ).toEqual([null]);
    },
  );
});

describe('an account that cannot be used', () => {
  it.each([
    [
      'is signed out',
      () => {
        signedIn.clear();
      },
    ],
    [
      'has its login in a file, which its own folder does not see',
      () => {
        signedIn.delete('arivera-acme');
        inFile.add('arivera-acme');
      },
    ],
    [
      'is held by a gh that would answer with the active one',
      () => {
        version = 'gh version 2.74.2 (2025-06-18)';
      },
    ],
    [
      'is held by a gh whose version cannot be read',
      () => {
        version = 'gh: killed';
      },
    ],
    [
      'has no gh',
      () => {
        ghPath = null;
      },
    ],
  ])(
    'is refused by GitHub and never replaced by the active one when it %s',
    async (_case, happens) => {
      const run = await projectWith('storefront', 'arivera-acme');
      await accounts.ofRun(run);
      happens();
      const account = await accounts.ofRun(run);
      expect(account?.problem).toContain('arivera-acme');
      expect(sentPast(codeAccountEnv(account), 'alex-rivera')).toBe(STAND_IN);
      expect(accounts.warningFor(run, account)).toEqual({
        message: account?.problem,
        severity: 'warning',
      });
      expect(accounts.warningFor(run, account)).toBeNull();
    },
  );

  it('is listed as unfit and cannot be chosen for a project or by default while its login is in a file', async () => {
    signedIn.delete('arivera-acme');
    inFile.add('arivera-acme');
    await expect(checkChoice('arivera-acme')).rejects.toThrow('in a file');
    await expect(service.setDefaultLogin('arivera-acme')).rejects.toThrow(
      'in a file',
    );
    expect(await service.defaultLogin()).toBeNull();
    expect((await listing.list()).github.accounts).toMatchObject([
      { login: 'alex-rivera', inFile: false },
      { login: 'arivera-acme', inFile: true },
    ]);
    await checkChoice('alex-rivera');
    await service.setDefaultLogin('alex-rivera');
    expect(await service.defaultLogin()).toBe('alex-rivera');
  });

  it.each<[string, () => void]>([
    ['does not say what the Keychain holds', () => (unanswered = 'keychain')],
    [
      'does not say what its own file holds',
      () => {
        signedIn.delete('alex-rivera');
        unanswered = 'settings';
      },
    ],
    ['is gone', () => (ghPath = null)],
  ])(
    'is not chosen anew while gh %s, and the choice made before stays',
    async (_case, happens) => {
      await service.setDefaultLogin('arivera-acme');
      happens();
      await expect(checkChoice('alex-rivera')).rejects.toThrow('Try again');
      await expect(service.setDefaultLogin('alex-rivera')).rejects.toThrow(
        'Try again',
      );
      expect(await service.defaultLogin()).toBe('arivera-acme');
    },
  );

  it('is looked for without renewing its token, also by a gh that knows no such flag', async () => {
    expect((await service.prepare('arivera-acme'))?.problem).toBeNull();
    const asked = (): string[] =>
      calls
        .map(({ line }) => line)
        .filter((line) => line.startsWith('auth token'));
    expect(asked().every((line) => line.endsWith('--no-refresh'))).toBe(true);
    oldFlags = true;
    expect((await service.prepare('arivera-acme'))?.problem).toBeNull();
  });

  const afterWaiting = async (ms: number, run: string) => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      gaveUpAfterMs = ms;
      return await accounts.ofRun(run);
    } finally {
      gaveUpAfterMs = null;
      vi.useRealTimers();
    }
  };

  it.each<[string, (run: string) => ReturnType<typeof accounts.ofRun>]>([
    [
      'does not answer',
      async (run) => {
        unanswered = 'keychain';
        return accounts.ofRun(run);
      },
    ],
    ['gives up waiting for the Keychain', (run) => afterWaiting(60_000, run)],
  ])(
    'stays in use while gh %s, and leaves its place to no other account',
    async (_case, ask) => {
      const run = await projectWith('storefront', 'arivera-acme');
      const account = await ask(run);
      expect(account?.problem).toContain('didn’t say');
      const env = codeAccountEnv(account);
      expect(sentPast(env, 'alex-rivera')).toBe('arivera-acme');
      signedIn.delete('arivera-acme');
      expect(sentPast(env, 'alex-rivera')).toBe(STAND_IN);
    },
  );

  it('is called signed out by a gh that answered late but had not given up on the Keychain', async () => {
    const run = await projectWith('storefront', 'arivera-acme');
    await accounts.ofRun(run);
    signedIn.delete('arivera-acme');
    const account = await afterWaiting(4_000, run);
    expect(account?.problem).toContain('signed out');
    expect(sentPast(codeAccountEnv(account), 'alex-rivera')).toBe(STAND_IN);
  });

  it('is refused while an older gh does not say, since that one would go on to the active account', async () => {
    version = 'gh version 2.96.0 (2026-07-02)';
    const run = await projectWith('storefront', 'arivera-acme');
    await accounts.ofRun(run);
    signedIn.delete('arivera-acme');
    const account = await afterWaiting(3_000, run);
    expect(account?.problem).toContain('didn’t say');
    expect(sentPast(codeAccountEnv(account), 'alex-rivera')).toBe(STAND_IN);
  });

  it('works again once it is signed in again', async () => {
    const run = await projectWith('storefront', 'arivera-acme');
    signedIn.clear();
    await accounts.ofRun(run);
    signedIn.add('arivera-acme');
    const account = await accounts.ofRun(run);
    expect(account?.problem).toBeNull();
    expect(sentPast(codeAccountEnv(account), 'alex-rivera')).toBe(
      'arivera-acme',
    );
  });

  it('starts nothing when the choice in Settings cannot be read, until one is made again', async () => {
    const run = await projectWith('storefront', null);
    mkdirSync(join(data.dir, 'code-accounts'));
    writeFileSync(join(data.dir, 'code-accounts', 'accounts.json'), '{"git');
    await expect(accounts.envOfRun(run)).rejects.toThrow('nothing was started');
    expect((await listing.list()).github).toMatchObject({
      defaultLogin: null,
      defaultUnread: true,
    });

    await service.setDefaultLogin(null);
    expect(await accounts.envOfRun(run)).toEqual({});
    expect((await listing.list()).github.defaultUnread).toBe(false);
  });

  it('starts nothing when its folder cannot be written', async () => {
    const run = await projectWith('storefront', 'arivera-acme');
    writeFileSync(join(data.dir, 'code-accounts'), 'not a folder');
    await expect(accounts.envOfRun(run)).rejects.toThrow('nothing was started');
  });
});

describe("the account's folder", () => {
  it('is the user’s alone, holds no token, and never has gh print one', async () => {
    await service.prepare('arivera-acme');
    const folder = join(data.dir, 'code-accounts', 'github', 'arivera-acme');
    expect(statSync(folder).mode & 0o777).toBe(0o700);
    const program = join('bin', 'gh');
    for (const name of ['config.yml', 'hosts.yml', 'gitconfig', program]) {
      const path = join(folder, name);
      expect(statSync(path).mode & 0o777).toBe(
        // `gh` would take the stand-in out of its settings.
        name === program ? 0o700 : name === 'hosts.yml' ? 0o400 : 0o600,
      );
      expect(
        readFileSync(path, 'utf8').replace(`oauth_token: ${STAND_IN}`, ''),
      ).not.toMatch(/oauth_token|gh[a-z]_/u);
    }
    expect(
      calls
        .filter(({ line }) => line.startsWith('auth token'))
        .every(({ discardStdout }) => discardStdout === true),
    ).toBe(true);
  });

  it('refuses a stored name that is no GitHub name, which could lead outside it', async () => {
    await expect(service.prepare('../../../etc')).rejects.toThrow(
      'not a GitHub user name',
    );
  });
});

describe('whose account reads, follows and merges a pull request', () => {
  const urlRef = {
    kind: 'github',
    host: 'github.com',
    path: 'Acme/storefront',
    owner: 'Acme',
    repo: 'storefront',
    number: 12,
    url: PR_URL,
  } as const;

  const opened = async (run: string): Promise<void> => {
    await orm.em.fork().nativeUpdate(
      Run,
      { id: run },
      {
        pullRequests: JSON.stringify([
          { owner: 'acme', repo: 'storefront', number: 12, url: PR_URL },
        ]),
      },
    );
  };

  it('merges as the project that opened it, and follows as its author, whichever thread gets its news', async () => {
    await opened(await projectWith('storefront', 'arivera-acme'));
    const receiver = await projectWith('blog', 'alex-rivera');
    const em = orm.em.fork();
    em.persist(
      Object.assign(new PullRequestFollow(), {
        runId: receiver,
        prKey: 'acme/storefront#12',
        url: PR_URL,
        account: 'third-account',
        openedAt: new Date(0).toISOString(),
      }),
    );
    await em.flush();
    expect(await accounts.loginOfPullRequest(urlRef, 'merge')).toBe(
      'arivera-acme',
    );
    expect(await accounts.loginOfPullRequest(urlRef, 'project')).toBe(
      'arivera-acme',
    );
    expect(await accounts.loginOfPullRequest(urlRef, 'author')).toBe(
      'third-account',
    );
  });

  it('names no account where threads of projects with different ones opened it', async () => {
    await opened(await projectWith('storefront', 'arivera-acme'));
    await opened(await projectWith('blog', 'alex-rivera'));
    expect(await accounts.loginOfPullRequest(urlRef, 'project')).toBe(
      LOGIN_UNKNOWN,
    );
    expect(await accounts.loginOfPullRequest(urlRef, 'merge')).toBe(
      LOGIN_UNKNOWN,
    );
  });

  it('reads one no thread is left of as the account of Settings, and merges it only while none is chosen', async () => {
    await projectWith('storefront', null);
    expect(await accounts.loginOfPullRequest(urlRef, 'merge')).toBeNull();
    await choose('storefront', 'arivera-acme');
    await service.setDefaultLogin('alex-rivera');
    expect(await accounts.loginOfPullRequest(urlRef, 'project')).toBe(
      'alex-rivera',
    );
    expect(await accounts.loginOfPullRequest(urlRef, 'merge')).toBe(
      LOGIN_UNKNOWN,
    );
  });
});

describe('whether an account may push', () => {
  it('asks as each account, and never reads a silent GitHub as no access', async () => {
    expect(
      await service.pushAccess(
        ['alex-rivera', 'arivera-acme'],
        'acme/storefront',
      ),
    ).toEqual([
      { login: 'alex-rivera', push: 'no' },
      { login: 'arivera-acme', push: 'yes' },
    ]);
    expect(await service.pushAccess(['arivera-acme'], 'other/app')).toEqual([
      { login: 'arivera-acme', push: 'unread' },
    ]);
    expect(await service.pushAccess(['arivera-acme'], 'odd/app')).toEqual([
      { login: 'arivera-acme', push: 'unread' },
    ]);
  });

  it('asks GitHub once for screens that ask together, and soon again after silence', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const asked = (): number =>
      calls.filter(({ line }) => line.startsWith('api repos/')).length;
    const ask = () => service.pushAccess(['arivera-acme'], 'other/app');
    try {
      await Promise.all([ask(), ask()]);
      await ask();
      expect(asked()).toBe(1);
      vi.setSystemTime(Date.now() + 31_000);
      await ask();
      expect(asked()).toBe(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('keeps an answer of GitHub for five minutes', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const asked = (): number =>
      calls.filter(({ line }) => line.startsWith('api repos/')).length;
    const ask = () => service.pushAccess(['arivera-acme'], 'acme/storefront');
    try {
      await ask();
      vi.setSystemTime(Date.now() + 4 * 60_000);
      await ask();
      expect(asked()).toBe(1);
      vi.setSystemTime(Date.now() + 61_000);
      await ask();
      expect(asked()).toBe(2);
    } finally {
      vi.useRealTimers();
    }
  });
});

/**
 * Real git, in a home of its own, with a stand-in `gh` that looks for a token
 * as the real one does: the account's own in the Keychain, else the active
 * account's.
 */
describe('git under a chosen account', () => {
  function world(
    userConfig: string,
    {
      answers = true,
      knowsNoRefresh = true,
      silent = false,
      waitedSeconds = 0,
      keychainWaitMs = 60_000,
    } = {},
  ) {
    const root = tempDir('code-account-git-');
    const gh = join(root, "Sam's tools", 'gh');
    const keychain = join(root, 'keychain');
    mkdirSync(join(root, "Sam's tools"));
    mkdirSync(keychain);
    writeFileSync(join(keychain, 'arivera-acme'), '');
    writeFileSync(
      gh,
      `#!/bin/sh
keychain='${keychain}'
if [ "$2" = token ]; then
  if [ "$7" != --no-refresh ]; then echo renewed >> '${root}/renewed'
  elif ! ${knowsNoRefresh}; then echo 'unknown flag: --no-refresh' >&2; exit 1; fi
  ${silent} && exit 1
  echo ${waitedSeconds} > '${root}/now'
  [ ${waitedSeconds} = 0 ] && [ -e "$keychain/$6" ] || grep -q '^            oauth_token' "$GH_CONFIG_DIR/hosts.yml" 2>/dev/null || { echo 'no oauth token found for github.com' >&2; exit 1; }
  exit
fi
[ "$3" = get ] && ${answers} || exit 0
user=$(sed -n "s/^    user: //p" "$GH_CONFIG_DIR/hosts.yml")
[ -e "$keychain/$user" ] || user=active
printf "username=%s\\npassword=of-%s\\n" "$user" "$user"
`,
    );
    chmodSync(gh, 0o755);
    const folder = join(root, 'Application Support', 'arivera-acme');
    mkdirSync(join(folder, 'bin'), { recursive: true });
    for (const [name, text] of Object.entries(
      codeAccountFiles(
        { login: 'arivera-acme', folder },
        { gh, usable: true, keychainWaitMs },
      ),
    )) {
      writeFileSync(join(folder, name), text, { mode: 0o700 });
    }
    writeFileSync(join(root, 'gitconfig'), userConfig);
    mkdirSync(join(root, 'clock'));
    writeFileSync(join(root, 'now'), '0');
    writeFileSync(
      join(root, 'clock', 'date'),
      `#!/bin/sh\ncat '${root}/now'\n`,
      { mode: 0o700 },
    );
    const askpass = join(root, 'askpass');
    writeFileSync(askpass, '#!/bin/sh\necho somebody-else\n', { mode: 0o700 });
    const env = {
      HOME: root,
      PATH: `${join(root, 'clock')}:${process.env.PATH}`,
      GIT_ASKPASS: askpass,
      GIT_CONFIG_GLOBAL: join(root, 'gitconfig'),
      GIT_CONFIG_NOSYSTEM: '1',
      GIT_TERMINAL_PROMPT: '0',
      GIT_CONFIG_COUNT: '1',
      GIT_CONFIG_KEY_0: 'user.name',
      GIT_CONFIG_VALUE_0: 'Sam User',
    };
    const run = (args: string[], input = '') =>
      spawnSync('git', args, {
        cwd: root,
        env: { ...env, ...codeAccountEnv({ folder }, env) },
        input,
        encoding: 'utf8',
      });
    const git = (args: string[], input = ''): string => {
      const { status, stdout, stderr } = run(args, input);
      expect(stderr).toBe('');
      expect(status).toBe(0);
      return stdout;
    };
    return {
      git,
      run,
      root,
      folder,
      env,
      signOut: () => rmSync(join(keychain, 'arivera-acme')),
      renewed: () => existsSync(join(root, 'renewed')),
    };
  }

  it('is refused once the account loses its token, though gh would answer with the active one’s', () => {
    const { run, signOut, renewed } = world('');
    signOut();
    const { status, stdout, stderr } = run(
      ['credential', 'fill'],
      'protocol=https\nhost=github.com\n\n',
    );
    expect(status).not.toBe(0);
    expect(stdout).toBe('');
    expect(stderr).toContain('arivera-acme is signed out');
    expect(renewed()).toBe(false);
  });

  it.each([
    ['does not say whether it holds a token', { silent: true }],
    ['gives up waiting for the Keychain', { waitedSeconds: 60 }],
    [
      'gives up waiting sooner and knows no --no-refresh',
      { waitedSeconds: 3, keychainWaitMs: 3_000, knowsNoRefresh: false },
    ],
  ])('is refused while gh %s, and not called signed out', (_case, how) => {
    const { status, stdout, stderr } = world('', how).run(
      ['credential', 'fill'],
      'protocol=https\nhost=github.com\n\n',
    );
    expect(status).not.toBe(0);
    expect(stdout).toBe('');
    expect(stderr).toContain('did not say');
  });

  it('is called signed out by a gh that answered late but had not given up on the Keychain', () => {
    const { stderr } = world('', { waitedSeconds: 4 }).run(
      ['credential', 'fill'],
      'protocol=https\nhost=github.com\n\n',
    );
    expect(stderr).toContain('arivera-acme is signed out');
  });

  it('asks a gh that knows no --no-refresh without it', () => {
    const { git, renewed } = world('', { knowsNoRefresh: false });
    expect(
      git(['credential', 'fill'], 'protocol=https\nhost=github.com\n\n'),
    ).toContain('username=arivera-acme');
    expect(renewed()).toBe(true);
  });

  it('ends git where gh gives no login, and asks no askpass program for another', () => {
    const { status, stdout } = world('', { answers: false }).run(
      ['credential', 'fill'],
      'protocol=https\nhost=github.com\n\n',
    );
    expect(status).not.toBe(0);
    expect(stdout).toBe('');
  });

  it('asks for the login before the first request, which would else carry one from ~/.netrc', () => {
    expect(
      world('').git([
        'config',
        '--get-urlmatch',
        'http.proactiveAuth',
        'https://github.com/acme/storefront.git',
      ]),
    ).toBe('basic\n');
  });

  it.each([
    ['', ''],
    [
      ', also where its repository turns off asking first',
      '\tproactiveAuth = none\n',
    ],
  ])(
    'sends no login of ~/.netrc where gh gives none%s',
    async (_case, ofRepository) => {
      const sent: string[] = [];
      const server = createServer(({ headers }, response) => {
        const [, login = ''] = headers.authorization?.split(' ') ?? [];
        sent.push(Buffer.from(login, 'base64').toString());
        response
          .writeHead(401, { 'www-authenticate': 'Basic realm="GitHub"' })
          .end();
      });
      server.listen(0, 'localhost');
      await once(server, 'listening');
      const host = `localhost:${(server.address() as AddressInfo).port}`;
      const address = `http://${host}/acme/storefront.git`;
      const { root, folder, env } = world(
        `[http "${address}"]\n${ofRepository}`,
        { answers: false },
      );
      writeFileSync(
        join(root, '.netrc'),
        'machine localhost login somebody-else password theirs\n',
        { mode: 0o600 },
      );
      const config = join(folder, 'gitconfig');
      writeFileSync(
        config,
        readFileSync(config, 'utf8')
          .replaceAll('https://', 'http://')
          .replaceAll('github.com', host),
      );
      const listing = (extra: Record<string, string>): Promise<boolean> =>
        new Promise((resolve) => {
          execFile(
            'git',
            ['ls-remote', address],
            { cwd: root, env: { ...env, ...extra } },
            (error) => resolve(error === null),
          );
        });
      expect(await listing(codeAccountEnv({ folder }, env))).toBe(false);
      expect(sent.join()).not.toContain('theirs');
      await listing({});
      expect(sent.join()).toContain('theirs');
      server.close();
    },
  );

  it('asks gh for the login in place of every helper the user has, and keeps the user’s own settings', () => {
    const { git, renewed } = world(
      '[credential]\n\thelper = "!echo password=of-somebody-else"\n[credential "https://github.com"]\n\thelper = "!echo password=of-somebody-else"\n',
    );
    expect(
      git(['credential', 'fill'], 'protocol=https\nhost=github.com\n\n'),
    ).toContain('username=arivera-acme\npassword=of-arivera-acme');
    expect(git(['config', 'user.name'])).toBe('Sam User\n');
    expect(renewed()).toBe(false);
  });

  it.each([
    'git@github.com:acme/storefront.git',
    'ssh://git@github.com/acme/storefront.git',
    'ssh://git@github.com:22/acme/storefront.git',
    'ssh://git@ssh.github.com:443/acme/storefront.git',
    'https://github.com/acme/storefront.git',
    'https://github.com/9lives/app',
  ])(
    'sends %s over https, where the account decides, even against the user’s own rule for SSH',
    (address) => {
      const { git } = world(
        '[url "git@github.com:"]\n\tinsteadOf = https://github.com/\n\tpushInsteadOf = https://github.com/\n',
      );
      expect(git(['ls-remote', '--get-url', address])).toMatch(
        /^https:\/\/github\.com\/(acme\/storefront\.git|9lives\/app)\n$/u,
      );
      git(['init', '-q', 'repo']);
      git(['-C', 'repo', 'remote', 'add', 'origin', address]);
      expect(
        git(['-C', 'repo', 'remote', 'get-url', '--push', 'origin']),
      ).toMatch(/^https:/u);
    },
  );

  it('leaves other hosts alone', () => {
    expect(
      world('').git([
        'ls-remote',
        '--get-url',
        'git@gitlab.com:acme/storefront.git',
      ]),
    ).toBe('git@gitlab.com:acme/storefront.git\n');
  });
});

/**
 * A stand-in `gh` that answers as cli/cli does: `auth token --secure-storage`
 * without a name gives the active account's token, an extension is started with
 * GH_PATH at this `gh` unless it is set, and `setup-git` names the same path.
 */
describe('a gh extension under a chosen account', () => {
  function world() {
    const root = tempDir('code-account-extension-');
    const gh = join(root, 'gh');
    const extension = join(root, 'gh-whoami');
    writeFileSync(
      extension,
      '#!/bin/sh\nexec "$GH_PATH" auth token --secure-storage --hostname github.com\n',
      { mode: 0o700 },
    );
    writeFileSync(
      gh,
      `#!/bin/sh
case "$1 $2" in
  'auth token')
    shift 2; host=github.com; user=active
    while [ $# -gt 0 ]; do
      case "$1" in
        --hostname|-h) host=$2; shift ;;
        --hostname=*) host=${'$'}{1#*=} ;;
        --user|-u) user=$2; shift ;;
      esac
      shift
    done
    [ "$user" = "$(cat '${root}/signed-out' 2>/dev/null)" ] && { echo 'no oauth token found for github.com' >&2; exit 1; }
    echo "of-$user on $host" ;;
  'auth setup-git') echo "${'$'}{GH_PATH:-$0}" ;;
  'auth git-credential') echo "${'$'}{GH_CONFIG_DIR:-the settings of the user}" ;;
  'whoami '*) GH_PATH="${'$'}{GH_PATH:-$0}" exec '${extension}' ;;
esac
`,
      { mode: 0o700 },
    );
    const folder = join(root, 'Application Support', 'arivera-acme');
    mkdirSync(join(folder, 'bin'), { recursive: true });
    for (const [name, text] of Object.entries(
      codeAccountFiles(
        { login: 'arivera-acme', folder },
        { gh, usable: true, keychainWaitMs: 60_000 },
      ),
    )) {
      writeFileSync(join(folder, name), text, { mode: 0o700 });
    }
    const own = { PATH: process.env.PATH };
    const run = (
      program: string,
      args: string[],
      env: NodeJS.ProcessEnv = { ...own, ...codeAccountEnv({ folder }, {}) },
    ) => {
      const { stdout, stderr } = spawnSync(program, args, {
        env,
        encoding: 'utf8',
      });
      return { stdout: stdout.trim(), stderr };
    };
    return {
      gh,
      wrapper: join(folder, 'bin', 'gh'),
      folder,
      own,
      run,
      signOut: () => writeFileSync(join(root, 'signed-out'), 'arivera-acme'),
    };
  }

  it.each(['wrapper', 'gh'] as const)(
    'gets the token of that account and of no other, started by %s',
    (program) => {
      const { run, signOut, ...paths } = world();
      expect(run(paths[program], ['whoami']).stdout).toBe(
        'of-arivera-acme on github.com',
      );
      signOut();
      const refused = run(paths[program], ['whoami']);
      expect(refused.stdout).toBe('');
      expect(refused.stderr).toContain('arivera-acme is signed out');
    },
  );

  it('gets it also where a script named another gh for extensions', () => {
    const { run, wrapper, gh, folder, own } = world();
    expect(
      run(wrapper, ['whoami'], {
        ...own,
        ...codeAccountEnv({ folder }, {}),
        GH_PATH: gh,
      }).stdout,
    ).toBe('of-arivera-acme on github.com');
  });

  it.each([
    [['--secure-storage'], 'of-arivera-acme on github.com'],
    [['--hostname=github.com'], 'of-arivera-acme on github.com'],
    [['-h', 'github.com', '-u', 'alex-rivera'], 'of-alex-rivera on github.com'],
    [['-h', 'ghe.acme.com'], 'of-active on ghe.acme.com'],
  ])(
    'names the account for github.com alone, and not over a name given: auth token %j',
    (args, answer) => {
      const { run, wrapper } = world();
      expect(run(wrapper, ['auth', 'token', ...args]).stdout).toBe(answer);
    },
  );

  it('keeps the account out of what gh writes into the user’s own git settings', () => {
    const { run, wrapper, gh, folder, own } = world();
    expect(run(wrapper, ['auth', 'setup-git']).stdout).toBe(gh);
    const credential = ['auth', 'git-credential', 'get'];
    expect(run(wrapper, credential).stdout).toBe(folder);
    expect(run(wrapper, credential, own).stdout).toBe(
      'the settings of the user',
    );
  });
});
