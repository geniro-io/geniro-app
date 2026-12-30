import { Plus } from 'lucide-react';
import { useRef, useState } from 'react';

import {
  codeEntries,
  type CodeEntry,
  codeHostWords,
  NOT_CHECKED,
} from '../code-accounts/code-host-state';
import { CodeSignInSteps } from '../code-accounts/code-sign-in-steps';
import {
  CODE_ROW_CLASS,
  CodeToolNotice,
  InstallCodeTool,
} from '../code-accounts/code-tool-parts';
import {
  CODE_HOST_NAME,
  CODE_TOOL,
  type CodeAccountsClient,
  type CodeAccountsController,
  type CodeHost,
  useCodeAccounts,
} from '../code-accounts/use-code-accounts';
import {
  type CodeSignInController,
  isSigningIn,
  useCodeSignIn,
} from '../code-accounts/use-code-sign-in';
import { useReturnedFocus } from '../code-accounts/use-returned-focus';
import { AttentionBar } from '../components/attention-bar';
import { CodeHostMark } from '../components/code-host-mark';
import { ConfirmDialog } from '../components/confirm-dialog';
import { RowActionsMenu } from '../components/row-actions-menu';
import { SettingsGroup, SettingsGroups } from '../components/settings-group';
import { SettingsPanel } from '../components/settings-panel';
import { SIGN_IN_AGAIN, SIGN_OUT } from '../components/signed-in-menu';
import { Button } from '../components/ui/button';
import { Row } from '../components/ui/row';
import { Skeleton } from '../components/ui/skeleton';
import { Tag } from '../components/ui/tag';
import { describeDaemonError } from '../daemon-api';
import { macDialogRow } from '../remote/on-your-mac';
import { CODE_ACCOUNTS_SETTINGS } from './catalog/code-accounts';

const HELP: Record<CodeHost, string> = {
  github:
    'Agents push code and open pull requests from the default account, the one gh also uses in Terminal. Your logins stay where gh keeps them: Geniro stores none.',
  gitlab:
    'One account for each server. The address of a project’s repository decides which server its agents use. Your logins stay where glab keeps them: Geniro stores none.',
};

/** Settings → GitHub and GitLab: the logins `gh` and `glab` keep, and signing in and out of them. */
export function CodeAccountsSettings({
  api,
  active = true,
}: {
  api: CodeAccountsClient | null;
  /** False while another page of the app is on show. */
  active?: boolean;
}): React.JSX.Element {
  const code = useCodeAccounts(api, active);
  const signing = useCodeSignIn(api, code.refresh);
  return (
    <SettingsGroups>
      {(['github', 'gitlab'] as const).map((host) => (
        <CodeHostGroup
          key={host}
          host={host}
          api={api}
          code={code}
          signing={signing}
        />
      ))}
    </SettingsGroups>
  );
}

function CodeHostGroup({
  host,
  api,
  code,
  signing,
}: {
  host: CodeHost;
  api: CodeAccountsClient | null;
  code: CodeAccountsController;
  signing: CodeSignInController;
}): React.JSX.Element {
  const add = useRef<HTMLButtonElement>(null);
  const [leaving, setLeaving] = useState<CodeEntry | null>(null);
  const { signIn } = signing;
  const entries = codeEntries(code.accounts, host);
  const adding = isSigningIn(signIn, host) && signIn?.place.row === null;
  useReturnedFocus(adding, add);
  const begin = (): void => signing.begin({ host, row: null });
  const canAdd = entries !== null && entries.length > 0 && !adding;
  return (
    <SettingsGroup
      title={CODE_HOST_NAME[host]}
      titleDot={<CodeHostMark host={host} />}
      settingId={CODE_ACCOUNTS_SETTINGS[host].id}
      help={HELP[host]}
      actions={
        canAdd ? (
          <Button
            ref={add}
            type="button"
            variant="secondary"
            size="sm"
            disabled={signIn !== null}
            onClick={begin}>
            <Plus aria-hidden="true" />
            {host === 'github' ? 'Add account' : 'Add server'}
          </Button>
        ) : undefined
      }>
      <SettingsPanel>
        {entries !== null && entries.length > 0 ? (
          entries.map((entry) => (
            <CodeEntryRow
              key={entry.name}
              host={host}
              entry={entry}
              signing={signing}
              onSignOut={() => setLeaving(entry)}
            />
          ))
        ) : adding ? null : (
          <NothingYet host={host} code={code} signing={signing} begin={begin} />
        )}
        {adding && signIn !== null ? (
          <div
            data-slot="new-code-account"
            className="flex flex-col gap-[10px] p-[14px]">
            <span className="text-[13px] leading-[18px] font-medium wrap-anywhere max-sm:text-[15px]">
              {host === 'github'
                ? 'New GitHub account'
                : (signIn.server ?? 'New GitLab server')}
            </span>
            <CodeSignInSteps controller={signing} signIn={signIn} />
          </div>
        ) : null}
        <CodeToolNotice
          host={host}
          accounts={code.accounts}
          install={code.install}
        />
      </SettingsPanel>
      {leaving === null ? null : (
        <SignOutDialog
          host={host}
          api={api}
          entry={leaving}
          others={(entries ?? []).filter(
            ({ name, state }) => name !== leaving.name && state === 'signed-in',
          )}
          refresh={code.refresh}
          onClose={() => setLeaving(null)}
        />
      )}
    </SettingsGroup>
  );
}

/** The one row of a host with no login to list: not read yet, not readable, its CLI missing, or not signed in. */
function NothingYet({
  host,
  code,
  signing,
  begin,
}: {
  host: CodeHost;
  code: CodeAccountsController;
  signing: CodeSignInController;
  begin: () => void;
}): React.JSX.Element {
  if (code.accounts === null && code.error === null) {
    return (
      <Row className={CODE_ROW_CLASS} role="status" aria-label="Checking…">
        <span className="flex flex-col gap-[6px]">
          <Skeleton className="w-[120px]" />
          <Skeleton className="w-[72px]" />
        </span>
      </Row>
    );
  }
  const { tone, word } = codeHostWords(code, host);
  const tool = code.accounts?.[host].tool ?? null;
  return (
    <Row
      gap={2.5}
      className={CODE_ROW_CLASS}
      data-slot="no-code-account"
      data-tone={tone}>
      <span
        role="status"
        className="min-w-0 flex-1 text-[13px] leading-[18px] text-muted-foreground max-sm:text-[14px]">
        {word}
      </span>
      {tool?.state === 'missing' ? (
        <InstallCodeTool
          host={host}
          tool={tool}
          install={code.install}
          then={begin}
        />
      ) : word === NOT_CHECKED ? (
        <Button
          type="button"
          variant="secondary"
          size="sm"
          busy={code.reading}
          onClick={() => void code.refresh()}>
          Check again
        </Button>
      ) : (
        <Button
          type="button"
          variant="secondary"
          size="sm"
          disabled={signing.signIn !== null}
          aria-label={`Sign in to ${CODE_HOST_NAME[host]}`}
          onClick={begin}>
          Sign in
        </Button>
      )}
    </Row>
  );
}

const STATE_WORDS = {
  'signed-in': 'Signed in',
  'signed-out': 'Signed out',
  unread: NOT_CHECKED,
} as const satisfies Record<CodeEntry['state'], string>;

function CodeEntryRow({
  host,
  entry,
  signing,
  onSignOut,
}: {
  host: CodeHost;
  entry: CodeEntry;
  signing: CodeSignInController;
  onSignOut: () => void;
}): React.JSX.Element {
  const press = useRef<HTMLButtonElement>(null);
  const { signIn } = signing;
  const here = isSigningIn(signIn, host) && signIn?.place.row === entry.name;
  useReturnedFocus(here, press);
  const signedOut = entry.state === 'signed-out';
  const begin = (): void => signing.begin({ host, row: entry.name });
  const line = here
    ? 'Signing in…'
    : entry.login !== null && entry.state === 'signed-in'
      ? entry.login
      : [STATE_WORDS[entry.state], entry.login].filter(Boolean).join(' · ');
  return (
    <div data-slot="code-account" className="flex flex-col">
      <Row gap={2.5} className={CODE_ROW_CLASS}>
        {signedOut && !here ? <AttentionBar /> : null}
        <span className="flex min-w-0 flex-1 flex-col gap-[2px]">
          <span className="flex min-w-0 items-center gap-[8px]">
            <span
              title={entry.name}
              className="min-w-0 truncate text-[13px]/[18px] font-medium max-sm:text-[15px]/[20px]">
              {entry.name}
            </span>
            {entry.active ? <Tag className="shrink-0">Default</Tag> : null}
          </span>
          <span
            title={line}
            className={
              signedOut && !here
                ? 'truncate text-[12px]/[16px] text-attention max-sm:text-[13px]/[18px]'
                : 'truncate text-[12px]/[16px] text-muted-foreground max-sm:text-[13px]/[18px]'
            }>
            {line}
          </span>
        </span>
        {signedOut && !here ? (
          <Button
            ref={press}
            type="button"
            variant="secondary"
            size="sm"
            disabled={signIn !== null}
            aria-label={`Sign in to ${entry.name}`}
            onClick={begin}>
            Sign in
          </Button>
        ) : null}
        <RowActionsMenu
          label={`Actions for ${entry.name}`}
          items={[
            ...(signedOut
              ? []
              : [
                  {
                    value: SIGN_IN_AGAIN,
                    label: 'Sign in again',
                    disabled: signIn !== null,
                  },
                ]),
            {
              value: SIGN_OUT,
              label: 'Sign out…',
              disabled: signIn !== null,
              ...macDialogRow(),
            },
          ]}
          onSelect={(value) => {
            if (value === SIGN_IN_AGAIN) {
              begin();
            } else {
              onSignOut();
            }
          }}
        />
      </Row>
      {here && signIn !== null ? (
        <CodeSignInSteps
          controller={signing}
          signIn={signIn}
          className="mx-[14px] mb-[14px]"
        />
      ) : null}
    </div>
  );
}

function SignOutDialog({
  host,
  api,
  entry,
  others,
  refresh,
  onClose,
}: {
  host: CodeHost;
  api: CodeAccountsClient | null;
  entry: CodeEntry;
  others: readonly CodeEntry[];
  refresh: () => Promise<boolean>;
  onClose: () => void;
}): React.JSX.Element {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const signOut = async (): Promise<void> => {
    if (api === null) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const { ok, message } = await api.signOutCodeAccount({
        codeSignOutDto: {
          target:
            host === 'github'
              ? { host, login: entry.name }
              : { host, server: entry.name },
        },
      });
      await refresh();
      if (ok) {
        onClose();
      } else {
        setError(message ?? 'The sign-out did not complete.');
      }
    } catch (err) {
      setError(describeDaemonError(err));
    } finally {
      setBusy(false);
    }
  };
  const after =
    host === 'gitlab' || others.length === 0
      ? 'Agents can’t push code there until you sign in again.'
      : entry.active
        ? `Agents go on as ${others.length === 1 ? others[0]?.name : 'another of your accounts'}.`
        : null;
  return (
    <ConfirmDialog
      open
      phoneSheet
      busy={busy}
      error={error}
      title={`Sign out of ${entry.name}?`}
      confirmLabel="Sign out"
      busyLabel="Signing out…"
      onCancel={onClose}
      onConfirm={() => void signOut()}>
      <span className="wrap-anywhere">
        This signs {CODE_TOOL[host]} out in Terminal too. {after}
      </span>
    </ConfirmDialog>
  );
}
