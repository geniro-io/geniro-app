import {
  type CodeAccountsClient,
  type CodeAccountsController,
  useCodeAccounts,
} from '../../code-accounts/use-code-accounts';

/** The CLI this Mac makes the sign-in of its servers to GitHub with. */
export interface HostTool {
  /** Null while it was not looked at. */
  tool:
    NonNullable<CodeAccountsController['accounts']>['github']['tool'] | null;
  install: CodeAccountsController['install'];
}

export function useHostTool(
  api: CodeAccountsClient | null,
  wanted: boolean,
): HostTool {
  const { accounts, install } = useCodeAccounts(api, wanted);
  return { tool: accounts?.github.tool ?? null, install };
}
