import type * as codeAccountEnv from '../code-account-env';
import type { ResolvedAccount, WorkOwner } from '../code-account-env';

/** What the daemon answers while no account is chosen. */
export const NO_ACCOUNT: ResolvedAccount = { login: null, env: null };

export const chosen = (login: string): ResolvedAccount => ({
  login,
  env: {
    GH_CONFIG_DIR: `/data/${login}`,
    GIT_CONFIG_COUNT: '1',
    GIT_CONFIG_KEY_0: 'include.path',
    GIT_CONFIG_VALUE_0: `/data/${login}/gitconfig`,
  },
});

/**
 * `../code-account-env` with the daemon answering for every address and folder
 * by `accounts.of`: no account chosen until a test chooses one.
 */
export const accounts: {
  of: (asked: string, owner?: WorkOwner) => ResolvedAccount;
} = {
  of: () => NO_ACCOUNT,
};

export async function fakeCodeAccounts(
  importOriginal: () => Promise<typeof codeAccountEnv>,
): Promise<typeof codeAccountEnv> {
  return {
    ...(await importOriginal()),
    pullRequestAccounts: async (_as, urls) =>
      urls.map((url) => accounts.of(url)),
    folderAccount: async (folder, owner) => accounts.of(folder, owner),
  };
}
