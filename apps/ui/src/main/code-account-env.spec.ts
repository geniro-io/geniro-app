import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  accountBinary,
  dropInheritedAccount,
  folderAccount,
  pullRequestAccounts,
  useCodeAccountDaemon,
  withAccount,
} from './code-account-env';

const WORK = {
  __GENIRO_CODE_ACCOUNT_FOLDER: '/data/work',
  GH_CONFIG_DIR: '/data/work',
  GH_PATH: '/data/work/bin/gh',
  GH_TOKEN: '',
  GITHUB_TOKEN: '',
  GIT_CONFIG_COUNT: '1',
  GIT_CONFIG_KEY_0: 'include.path',
  GIT_CONFIG_VALUE_0: '/data/work/gitconfig',
};
const URLS = ['https://github.com/a/b/pull/1', 'https://github.com/a/c/pull/2'];

const daemon = (answer: () => Response): void => {
  useCodeAccountDaemon(() => ({
    host: '127.0.0.1',
    port: 1,
    token: 'tok',
    version: '0',
    startedAt: '',
  }));
  vi.stubGlobal('fetch', async () => answer());
};

afterEach(() => {
  vi.unstubAllGlobals();
  useCodeAccountDaemon(() => null);
});

describe('whose account Geniro’s own gh and git act as', () => {
  it('is what the daemon answers, address by address', async () => {
    const work = { login: 'work', env: WORK };
    daemon(() => Response.json({ accounts: [work, null] }));
    expect(await pullRequestAccounts('project', URLS)).toEqual([
      work,
      'unknown',
    ]);
  });

  it.each([
    ['refuses', () => new Response('{}', { status: 400 })],
    [
      'answers for another number of them',
      () => Response.json({ accounts: [] }),
    ],
    [
      'cannot be reached',
      () => {
        throw new Error('connection refused');
      },
    ],
  ])(
    'is unknown, never the active one, when the daemon %s',
    async (_, answer) => {
      daemon(answer);
      expect(await pullRequestAccounts('project', URLS)).toEqual([
        'unknown',
        'unknown',
      ]);
      expect(await folderAccount('/repo')).toBe('unknown');
    },
  );

  it('is unknown while no daemon runs', async () => {
    expect(await folderAccount('/repo')).toBe('unknown');
  });
});

describe('the env of an account', () => {
  it('runs the gh that checks the account before every call', () => {
    expect(accountBinary('/opt/bin/gh', WORK)).toBe('/data/work/bin/gh');
    expect(accountBinary('/opt/bin/gh', null)).toBe('/opt/bin/gh');
  });

  it('keeps the git entries the user already has', () => {
    const env = withAccount(
      {
        GIT_CONFIG_COUNT: '1',
        GIT_CONFIG_KEY_0: 'user.name',
        GIT_CONFIG_VALUE_0: 'Sam',
      },
      WORK,
    );
    expect(env).toMatchObject({
      GIT_CONFIG_COUNT: '2',
      GIT_CONFIG_KEY_0: 'user.name',
      GIT_CONFIG_KEY_1: 'include.path',
      GIT_CONFIG_VALUE_1: '/data/work/gitconfig',
    });
    expect(withAccount(env, null)).toBe(env);
  });

  it('is dropped whole by a Geniro opened from an agent’s shell, and nothing else is', () => {
    const own = {
      PATH: '/bin',
      GIT_CONFIG_COUNT: '1',
      GIT_CONFIG_KEY_0: 'user.name',
      GIT_CONFIG_VALUE_0: 'Sam',
    };
    const inherited = withAccount(
      { ...own, PATH: '/data/work/bin:/bin' },
      WORK,
    );
    dropInheritedAccount(inherited);
    expect(inherited).toEqual(own);
    const plain = { PATH: '/bin', GH_CONFIG_DIR: '/mine', GH_TOKEN: 'mine' };
    dropInheritedAccount(plain);
    expect(plain).toEqual({
      PATH: '/bin',
      GH_CONFIG_DIR: '/mine',
      GH_TOKEN: 'mine',
    });
  });
});
