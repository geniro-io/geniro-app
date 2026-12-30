import { LogIn, RefreshCw } from 'lucide-react';
import { useRef } from 'react';

import { CodeHostMark } from '../components/code-host-mark';
import { SettingsPanel } from '../components/settings-panel';
import { StatusDot } from '../components/status-dot';
import { Button } from '../components/ui/button';
import { Row } from '../components/ui/row';
import { codeEntries, codeHostWords } from './code-host-state';
import { CodeSignInSteps } from './code-sign-in-steps';
import {
  CODE_ROW_CLASS,
  CodeToolNotice,
  InstallCodeTool,
} from './code-tool-parts';
import {
  CODE_HOST_NAME,
  type CodeAccountsController,
  type CodeHost,
} from './use-code-accounts';
import { type CodeSignInController, isSigningIn } from './use-code-sign-in';
import { useReturnedFocus } from './use-returned-focus';

/** Setup's list of code hosts: one row for GitHub and one for GitLab, each signed in where it stands. */
export function ConnectCode({
  code,
  signing,
}: {
  code: CodeAccountsController;
  signing: CodeSignInController;
}): React.JSX.Element {
  return (
    <div className="flex flex-col gap-[8px]">
      <SettingsPanel>
        <CodeHostRow host="github" code={code} signing={signing} />
        <CodeToolNotice
          host="github"
          accounts={code.accounts}
          install={code.install}
        />
        <CodeHostRow host="gitlab" code={code} signing={signing} />
        <CodeToolNotice
          host="gitlab"
          accounts={code.accounts}
          install={code.install}
        />
      </SettingsPanel>
      <div className="flex min-h-[28px] items-center justify-between gap-[8px]">
        <p className="text-[13px] text-hint">
          Already use gh or glab? Geniro finds those accounts by itself.
        </p>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="-mr-[8px] max-sm:text-[13px]"
          busy={code.reading && code.accounts !== null}
          disabled={code.accounts === null && code.error === null}
          onClick={() => void code.refresh()}>
          <RefreshCw aria-hidden="true" />
          Check again
        </Button>
      </div>
    </div>
  );
}

function CodeHostRow({
  host,
  code,
  signing,
}: {
  host: CodeHost;
  code: CodeAccountsController;
  signing: CodeSignInController;
}): React.JSX.Element {
  const press = useRef<HTMLButtonElement>(null);
  const { signIn } = signing;
  const here = isSigningIn(signIn, host);
  useReturnedFocus(here, press);
  const asksServer = here && signIn?.stage.kind === 'server';
  const over =
    here && (signIn?.stage.kind === 'ended' || signIn?.stage.kind === 'token');
  const words =
    here && !asksServer && !over
      ? { tone: 'unknown' as const, word: 'Signing in…' }
      : codeHostWords(code, host);
  const tool = code.accounts?.[host].tool ?? null;
  const entries = codeEntries(code.accounts, host);
  const begin = (): void => signing.begin({ host, row: null });
  const signedIn = entries?.some(({ state }) => state === 'signed-in') === true;
  return (
    <div data-slot="code-host" data-host={host} className="flex flex-col">
      <Row gap={2.5} className={CODE_ROW_CLASS}>
        <span className="flex size-[28px] shrink-0 items-center justify-center rounded-control bg-accent">
          <CodeHostMark host={host} />
        </span>
        <span className="flex min-w-0 flex-1 flex-col gap-[2px]">
          <span className="truncate text-[13px]/[18px] font-medium max-sm:text-[15px]/[20px]">
            {CODE_HOST_NAME[host]}
          </span>
          <span
            data-slot="code-host-state"
            role="status"
            className="flex min-w-0"
            title={words.word}>
            <StatusDot
              tone={words.tone}
              word={words.word}
              className="max-sm:text-[13px]/[18px]"
            />
          </span>
        </span>
        {here || tool === null ? null : tool.state === 'missing' ? (
          <InstallCodeTool
            host={host}
            tool={tool}
            install={code.install}
            then={begin}
          />
        ) : entries === null ? null : (
          <Button
            ref={press}
            type="button"
            variant="secondary"
            size="sm"
            disabled={signIn !== null}
            aria-label={
              signedIn ? undefined : `Sign in to ${CODE_HOST_NAME[host]}`
            }
            onClick={begin}>
            {signedIn ? (
              host === 'github' ? (
                'Add account'
              ) : (
                'Add server'
              )
            ) : (
              <>
                <LogIn aria-hidden="true" />
                Sign in
              </>
            )}
          </Button>
        )}
      </Row>
      {here && signIn !== null ? (
        <CodeSignInSteps
          controller={signing}
          signIn={signIn}
          className="mr-[14px] mb-[14px] ml-[52px] max-sm:ml-[14px]"
        />
      ) : null}
    </div>
  );
}
