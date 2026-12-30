import { Smartphone, TriangleAlert } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

import {
  codeEntries,
  defaultLogin,
  missingSignIn,
  sameLogin,
} from '../code-accounts/code-host-state';
import { CodeSignInSteps } from '../code-accounts/code-sign-in-steps';
import {
  InstallCodeTool,
  UpdateCodeTool,
} from '../code-accounts/code-tool-parts';
import { useCodeAccess } from '../code-accounts/use-code-access';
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
import { ActionMenu } from '../components/action-menu';
import { Button } from '../components/ui/button';
import { useNarrowViewport } from '../components/use-narrow-viewport';
import { isRemoteRuntime } from '../remote/remote-session';
import { NoticeLine } from './checkout-notes';

export interface RunTaskSignIn {
  /** The one line that says a pull request cannot be opened, with the press that fixes it. */
  warning: React.JSX.Element | null;
  /** Said in its place where nothing could be checked. */
  note: React.JSX.Element | null;
  /** The sign-in that press started. */
  steps: React.JSX.Element | null;
}

const NOTHING: RunTaskSignIn = { warning: null, note: null, steps: null };

/**
 * Says before a run that agents have no login where the folder's code lives, or
 * one that cannot push there, and offers the press that fixes it; silent on
 * anything less certain. It never holds the run. A phone is told where code
 * lives only for a folder some thread works in; for any other it says so, since
 * the accounts alone never tell which one a repository needs.
 */
export function useRunTaskSignIn(
  api: CodeAccountsClient | null,
  /** Null while the dialog is closed, and where the agent opens no pull request. */
  folder: string | null,
  /** The run works in that folder on its checked-out branch, not in a new copy. */
  onBranch: boolean,
  /** Holds the warning back while the dialog says something more pressing. */
  quiet: boolean,
  /** The GitHub account the task's project chose, and what chooses another for it: it answers what refused it. */
  account: {
    own: string | null;
    choose: (login: string) => Promise<string | null>;
  },
): RunTaskSignIn {
  const read = useProjectCode(folder, onBranch);
  const server = read?.place === 'host' ? read.host : null;
  const code = useCodeAccounts(api, server !== null);
  const signing = useCodeSignIn(api, code.refresh);
  const { signIn, cancel } = signing;
  const [choosing, setChoosing] = useState(false);
  const [chooseError, setChooseError] = useState<string | null>(null);
  const choose = (login: string): void => {
    setChoosing(true);
    setChooseError(null);
    void account.choose(login).then((error) => {
      setChoosing(false);
      setChooseError(error);
    });
  };
  const closed = folder === null;
  useEffect(() => {
    if (closed) {
      cancel();
      setChooseError(null);
    }
  }, [closed, cancel]);
  const missing = missingSignIn(code.accounts, server, account.own);
  const repository = read?.place === 'host' ? read.repository : null;
  const access = useCodeAccess(
    api,
    repository,
    code.accounts !== null && missing === null && signIn === null,
  );
  if (signIn !== null) {
    return {
      warning: null,
      note: null,
      steps: <Steps signing={signing} signIn={signIn} />,
    };
  }
  if (!quiet && read?.place === 'unread' && isRemoteRuntime()) {
    return { warning: null, note: <NotChecked />, steps: null };
  }
  if (quiet || code.accounts === null) {
    return NOTHING;
  }
  const used = account.own ?? defaultLogin(code.accounts);
  if (missing === null) {
    const accounts = code.accounts.github.accounts ?? [];
    const using = accounts.find(({ login }) => sameLogin(login, used));
    if (
      repository === null ||
      using === undefined ||
      access(using.login) !== 'no'
    ) {
      return NOTHING;
    }
    const { tool } = code.accounts.github;
    const able = accounts
      .map(({ login }) => login)
      .filter((login) => access(login) === 'yes');
    return {
      steps: null,
      note: null,
      warning: (
        <Warning
          error={chooseError}
          action={
            tool.state === 'outdated' ? (
              <UpdateCodeTool
                host="github"
                tool={tool}
                install={code.install}
              />
            ) : able.length === 0 ? (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                className="focus-outline-inset"
                onClick={() => signing.begin({ host: 'github', row: null })}>
                Add account
              </Button>
            ) : (
              <UseAnother able={able} busy={choosing} onUse={choose} />
            )
          }>
          {using.login} can’t push to {repository}.
        </Warning>
      ),
    };
  }
  const { host, why } = missing;
  const begin = (): void =>
    signing.begin({
      host,
      row:
        host === 'gitlab'
          ? server
          : (codeEntries(code.accounts, host)?.find(({ name }) =>
              sameLogin(name, used),
            )?.name ?? null),
    });
  return {
    steps: null,
    note: null,
    warning: (
      <Warning
        error={
          code.accounts[host].tool.installError === null
            ? null
            : `Homebrew couldn’t ${why === 'cli-outdated' ? 'update' : 'install'} ${CODE_TOOL[host]}: ${code.accounts[host].tool.installError}`
        }
        action={
          why === 'signed-out' ? (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              className="focus-outline-inset"
              aria-label={`Sign in to ${placeOf(host, server)}`}
              onClick={begin}>
              Sign in
            </Button>
          ) : why === 'cli-missing' ? (
            <InstallCodeTool
              host={host}
              tool={code.accounts[host].tool}
              install={code.install}
              then={begin}
            />
          ) : (
            <UpdateCodeTool
              host={host}
              tool={code.accounts[host].tool}
              install={code.install}
            />
          )
        }>
        {why === 'cli-missing'
          ? `Needs ${CODE_HOST_NAME[host]}’s own app, ${CODE_TOOL[host]}.`
          : why === 'cli-outdated'
            ? `${CODE_TOOL[host]} is too old to use ${used ?? 'the chosen account'}.`
            : host === 'github' && account.own !== null
              ? `Not signed in to GitHub as ${account.own}.`
              : `Not signed in to ${placeOf(host, server)}.`}{' '}
        Agents can’t open a {host === 'github' ? 'pull' : 'merge'} request.
      </Warning>
    ),
  };
}

/**
 * Switches the project to an account that can push: the only one at once, one
 * of several from a menu. A phone's row cannot hold a whole login, so there
 * the menu shows even a single one before it is taken.
 */
function UseAnother({
  able,
  busy,
  onUse,
}: {
  able: readonly string[];
  busy: boolean;
  onUse: (login: string) => void;
}): React.JSX.Element {
  const press = useRef<HTMLButtonElement>(null);
  const phone = useNarrowViewport();
  const [open, setOpen] = useState(false);
  const only = able.length === 1 && !phone ? able[0] : undefined;
  const words =
    only !== undefined ? `Use ${only}` : phone ? 'Change' : 'Change account';
  return (
    <>
      <Button
        ref={press}
        type="button"
        variant="secondary"
        size="sm"
        className="max-w-[45%] focus-outline-inset max-sm:max-w-none"
        title={words}
        busy={busy}
        {...(only === undefined
          ? {
              'aria-label': 'Change account',
              'aria-haspopup': 'menu' as const,
              'aria-expanded': open,
            }
          : {})}
        onClick={() =>
          only === undefined ? setOpen((was) => !was) : onUse(only)
        }>
        <span className="truncate leading-[18px]">{words}</span>
      </Button>
      <ActionMenu
        open={open}
        title="Accounts that can push"
        triggerRef={press}
        groups={[
          {
            items: able.map((login) => ({
              value: login,
              label: login,
              action: true,
            })),
          },
        ]}
        onSelect={(login) => {
          setOpen(false);
          onUse(login);
        }}
        onClose={() => setOpen(false)}
      />
    </>
  );
}

/** One line of the Run notice, with its one press. */
function Warning({
  children,
  error = null,
  action,
}: {
  children: React.ReactNode;
  error?: string | null;
  action: React.ReactNode;
}): React.JSX.Element {
  return (
    <div
      role="status"
      data-slot="run-task-sign-in"
      className="flex items-center gap-[10px] max-sm:[&_[data-slot=button]]:h-touch">
      <div className="min-w-0 flex-1">
        <NoticeLine icon={TriangleAlert} iconClassName="text-attention">
          <p>{children}</p>
          {error === null ? null : <p className="text-destructive">{error}</p>}
        </NoticeLine>
      </div>
      {action}
    </div>
  );
}

function NotChecked(): React.JSX.Element {
  return (
    <div role="status" data-slot="run-task-not-checked">
      <NoticeLine icon={Smartphone} iconClassName="text-muted-foreground">
        A phone can’t check here whether agents can push code. Your Mac can.
      </NoticeLine>
    </div>
  );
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
      <CodeSignInSteps
        controller={signing}
        signIn={signIn}
        className="p-0 max-sm:p-0"
      />
    </section>
  );
}
