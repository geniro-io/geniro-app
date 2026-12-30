import { TriangleAlert } from 'lucide-react';
import { useEffect } from 'react';

import { codeEntries, missingSignIn } from '../code-accounts/code-host-state';
import { CodeSignInSteps } from '../code-accounts/code-sign-in-steps';
import { InstallCodeTool } from '../code-accounts/code-tool-parts';
import {
  CODE_HOST_NAME,
  CODE_TOOL,
  type CodeAccountsClient,
  type CodeHost,
  useCodeAccounts,
} from '../code-accounts/use-code-accounts';
import {
  type CodeSignIn,
  type CodeSignInController,
  useCodeSignIn,
} from '../code-accounts/use-code-sign-in';
import { useProjectCode } from '../code-accounts/use-project-code';
import { Button } from '../components/ui/button';

export interface RunTaskSignIn {
  /** The one line that says a pull request cannot be opened, with the press that fixes it. */
  warning: React.JSX.Element | null;
  /** The sign-in that press started. */
  steps: React.JSX.Element | null;
}

/** Says before a run that agents have no login where the folder's code lives, and signs in on the spot; silent on anything less certain. */
export function useRunTaskSignIn(
  api: CodeAccountsClient | null,
  /** Null while the dialog is closed, and where the agent opens no pull request. */
  folder: string | null,
  /** Holds the warning back while the dialog says something more pressing. */
  quiet: boolean,
): RunTaskSignIn {
  const read = useProjectCode(folder);
  const server = read?.place === 'host' ? read.host : null;
  const code = useCodeAccounts(api, server !== null);
  const signing = useCodeSignIn(api, code.refresh);
  const { signIn, cancel } = signing;
  const closed = folder === null;
  useEffect(() => {
    if (closed) {
      cancel();
    }
  }, [closed, cancel]);
  const missing = missingSignIn(code.accounts, server);
  if (signIn !== null) {
    return {
      warning: null,
      steps: <Steps signing={signing} signIn={signIn} />,
    };
  }
  if (quiet || missing === null || code.accounts === null) {
    return { warning: null, steps: null };
  }
  const { host, why } = missing;
  const begin = (): void =>
    signing.begin({
      host,
      row:
        host === 'gitlab'
          ? server
          : (codeEntries(code.accounts, host)?.find(({ active }) => active)
              ?.name ?? null),
    });
  return {
    steps: null,
    warning: (
      <div
        role="status"
        data-slot="run-task-sign-in"
        className="flex items-start gap-[6px] max-sm:[&_[data-slot=button]]:h-touch">
        <span className="flex h-[28px] shrink-0 items-center text-attention max-sm:h-touch">
          <TriangleAlert className="size-[13px]" aria-hidden />
        </span>
        <p className="flex min-h-[28px] min-w-0 flex-1 flex-col justify-center max-sm:min-h-touch">
          <span className="wrap-anywhere">
            {why === 'signed-out'
              ? `Not signed in to ${placeOf(host, server)}.`
              : `Needs ${CODE_HOST_NAME[host]}’s own app, ${CODE_TOOL[host]}.`}{' '}
            Agents can’t open a {host === 'github' ? 'pull' : 'merge'} request.
          </span>
          {code.accounts[host].tool.installError === null ? null : (
            <span className="wrap-anywhere text-destructive">
              Homebrew couldn’t install {CODE_TOOL[host]}:{' '}
              {code.accounts[host].tool.installError}
            </span>
          )}
        </p>
        {why === 'cli-missing' ? (
          <InstallCodeTool
            host={host}
            tool={code.accounts[host].tool}
            install={code.install}
            then={begin}
          />
        ) : (
          <Button
            type="button"
            variant="secondary"
            size="sm"
            className="focus-outline-inset"
            aria-label={`Sign in to ${placeOf(host, server)}`}
            onClick={begin}>
            Sign in
          </Button>
        )}
      </div>
    ),
  };
}

function placeOf(host: CodeHost, server: string | null): string {
  return host === 'github'
    ? CODE_HOST_NAME.github
    : (server ?? CODE_HOST_NAME.gitlab);
}

function Steps({
  signing,
  signIn,
}: {
  signing: CodeSignInController;
  signIn: CodeSignIn;
}): React.JSX.Element {
  return (
    <section
      data-slot="run-task-signing-in"
      aria-label={`Sign in to ${placeOf(signIn.place.host, signIn.server)}`}>
      <CodeSignInSteps controller={signing} signIn={signIn} />
    </section>
  );
}
