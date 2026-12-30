import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from 'node:fs';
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
import { CodeAccountService } from '../../agents/services/code-account.service';
import {
  codeAccountEnv,
  codeAccountFiles,
} from '../../agents/utils/code-account-env';
import { ProjectDao } from '../../projects/dao/project.dao';
import { Project } from '../../projects/entity/project.entity';
import type { ProjectRootsService } from '../../projects/services/project-roots.service';
import { ProjectScopeService } from '../../projects/services/project-scope.service';
import { PullRequestFollow } from '../../runs/entity/pull-request-follow.entity';
import { Run } from '../../runs/entity/run.entity';
import { TaskDao } from '../../tasks/dao/task.dao';
import { Task } from '../../tasks/entity/task.entity';
import { fakeTools, type ToolCall } from '../__tests__/fake-tools';
import { CodeAccountsService } from './code-accounts.service';
import { GithubAccountService } from './github-account.service';

const data = vi.hoisted(() => ({ dir: '' }));
vi.mock('../../../environments', async (importOriginal) => {
  const actual = await importOriginal<typeof environments>();
  return {
    ...actual,
    environment: {
      ...actual.environment,
      get userDataDir() {
        return data.dir;
      },
    },
  };
});

const PR_URL = 'https://github.com/Acme/storefront/pull/12';

let orm: MikroORM;
/** The accounts `gh` holds a token for. */
let signedIn: Set<string>;
let version: string;
let ghPath: string | null;
let calls: ToolCall[];
let service: GithubAccountService;
let listing: CodeAccountsService;
let accounts: CodeAccountService;

beforeEach(async () => {
  data.dir = tempDir('code-accounts-');
  signedIn = new Set(['alex-rivera', 'arivera-acme']);
  version = 'gh version 2.108.0 (2026-12-16)';
  ghPath = '/opt/tools/gh';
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
      line.startsWith('auth token --hostname github.com --user ')
        ? { code: signedIn.has(line.split(' ').at(-1) ?? '') ? 0 : 1 }
        : undefined,
    ({ line }) =>
      line.startsWith('auth status')
        ? { code: 1, stderr: 'No GitLab instances have been authenticated' }
        : undefined,
    ({ line, env }) =>
      line.startsWith('api repos/acme/')
        ? env?.GH_CONFIG_DIR?.endsWith('arivera-acme')
          ? { stdout: 'true\n' }
          : { code: 1, stderr: 'gh: Not Found (HTTP 404)' }
        : undefined,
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

  it('takes a new choice at the next start', async () => {
    const run = await projectWith('storefront', 'arivera-acme');
    await accounts.ofRun(run);
    await choose('storefront', 'alex-rivera');
    expect((await accounts.ofRun(run))?.login).toBe('alex-rivera');
  });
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
      expect(hostsOf(codeAccountEnv(account))).toContain(
        'oauth_token: signed-out',
      );
      expect(accounts.warningFor(run, account)).toEqual({
        message: account?.problem,
        severity: 'warning',
      });
      expect(accounts.warningFor(run, account)).toBeNull();
    },
  );

  it('works again once it is signed in again', async () => {
    const run = await projectWith('storefront', 'arivera-acme');
    signedIn.clear();
    await accounts.ofRun(run);
    signedIn.add('arivera-acme');
    const account = await accounts.ofRun(run);
    expect(account?.problem).toBeNull();
    expect(hostsOf(codeAccountEnv(account))).not.toContain('oauth_token');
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
    for (const name of readdirSync(folder)) {
      expect(statSync(join(folder, name)).mode & 0o777).toBe(0o600);
      expect(readFileSync(join(folder, name), 'utf8')).not.toMatch(
        /token|gh[a-z]_/u,
      );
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

  it('merges as the project’s account now and follows as the one it was opened under', async () => {
    const run = await projectWith('storefront', 'alex-rivera');
    const em = orm.em.fork();
    em.persist(
      Object.assign(new PullRequestFollow(), {
        runId: run,
        prKey: 'acme/storefront#12',
        url: PR_URL,
        account: 'arivera-acme',
        openedAt: new Date(0).toISOString(),
      }),
    );
    await em.flush();
    expect(await accounts.loginOfPullRequest(urlRef, 'project')).toBe(
      'alex-rivera',
    );
    expect(await accounts.loginOfPullRequest(urlRef, 'author')).toBe(
      'arivera-acme',
    );
    await orm.em
      .fork()
      .nativeUpdate(Project, { id: 'storefront' }, { githubAccount: null });
    expect(await accounts.loginOfPullRequest(urlRef, 'author')).toBe(
      'arivera-acme',
    );
  });

  it('finds the thread of one that is not followed by what the thread recorded', async () => {
    const run = await projectWith('storefront', 'arivera-acme');
    await orm.em.fork().nativeUpdate(
      Run,
      { id: run },
      {
        pullRequests: JSON.stringify([
          { owner: 'acme', repo: 'storefront', number: 12, url: PR_URL },
        ]),
      },
    );
    await service.setDefaultLogin('alex-rivera');
    expect(await accounts.loginOfPullRequest(urlRef, 'project')).toBe(
      'arivera-acme',
    );
    expect(
      await accounts.loginOfPullRequest(
        { ...urlRef, number: 1, url: PR_URL.replace('/12', '/1') },
        'project',
      ),
    ).toBe('alex-rivera');
    expect(
      await accounts.loginOfPullRequest(
        { ...urlRef, path: 'me/storefront', owner: 'me' },
        'project',
      ),
    ).toBe('alex-rivera');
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
  });
});

/** Real git, in a home of its own, with a stand-in `gh` that answers with the account its folder names. */
describe('git under a chosen account', () => {
  function world(
    userConfig: string,
  ): (args: string[], input?: string) => string {
    const root = tempDir('code-account-git-');
    const gh = join(root, "Sam's tools", 'gh');
    mkdirSync(join(root, "Sam's tools"));
    writeFileSync(
      gh,
      '#!/bin/sh\n[ "$3" = get ] || exit 0\nuser=$(sed -n "s/^    user: //p" "$GH_CONFIG_DIR/hosts.yml")\nprintf "username=%s\\npassword=of-%s\\n" "$user" "$user"\n',
    );
    chmodSync(gh, 0o755);
    const folder = join(root, 'Application Support', 'arivera-acme');
    mkdirSync(folder, { recursive: true });
    for (const [name, text] of Object.entries(
      codeAccountFiles('arivera-acme', { gh, usable: true }),
    )) {
      writeFileSync(join(folder, name), text);
    }
    writeFileSync(join(root, 'gitconfig'), userConfig);
    const env = {
      HOME: root,
      PATH: process.env.PATH,
      GIT_CONFIG_GLOBAL: join(root, 'gitconfig'),
      GIT_CONFIG_NOSYSTEM: '1',
      GIT_TERMINAL_PROMPT: '0',
      GIT_CONFIG_COUNT: '1',
      GIT_CONFIG_KEY_0: 'user.name',
      GIT_CONFIG_VALUE_0: 'Sam User',
    };
    return (args, input = '') => {
      const { status, stdout, stderr } = spawnSync('git', args, {
        cwd: root,
        env: { ...env, ...codeAccountEnv({ folder }, env) },
        input,
        encoding: 'utf8',
      });
      expect(stderr).toBe('');
      expect(status).toBe(0);
      return stdout;
    };
  }

  it('asks gh for the login in place of every helper the user has, and keeps the user’s own settings', () => {
    const git = world(
      '[credential]\n\thelper = "!echo password=of-somebody-else"\n[credential "https://github.com"]\n\thelper = "!echo password=of-somebody-else"\n',
    );
    expect(
      git(['credential', 'fill'], 'protocol=https\nhost=github.com\n\n'),
    ).toContain('username=arivera-acme\npassword=of-arivera-acme');
    expect(git(['config', 'user.name'])).toBe('Sam User\n');
  });

  it.each([
    'git@github.com:acme/storefront.git',
    'ssh://git@github.com/acme/storefront.git',
    'ssh://git@ssh.github.com:443/acme/storefront.git',
    'https://github.com/acme/storefront.git',
    'https://github.com/9lives/app',
  ])(
    'sends %s over https, where the account decides, even against the user’s own rule for SSH',
    (address) => {
      const git = world(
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
      world('')([
        'ls-remote',
        '--get-url',
        'git@gitlab.com:acme/storefront.git',
      ]),
    ).toBe('git@gitlab.com:acme/storefront.git\n');
  });
});
