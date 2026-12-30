import type * as codeAccountEnv from '../code-account-env';
import type { ResolvedAccount } from '../code-account-env';

/**
 * `../code-account-env` with the daemon answering for every address and folder
 * by `accounts.of`: no account chosen until a test chooses one.
 */
export const accounts: { of: (asked: string) => ResolvedAccount } = {
  of: () => null,
};

export async function fakeCodeAccounts(
  importOriginal: () => Promise<typeof codeAccountEnv>,
): Promise<typeof codeAccountEnv> {
  return {
    ...(await importOriginal()),
    pullRequestAccounts: async (_as, urls) =>
      urls.map((url) => accounts.of(url)),
    folderAccount: async (folder) => accounts.of(folder),
  };
}
