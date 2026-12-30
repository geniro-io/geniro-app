import { ExternalLink } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

import { DeviceCodePanel } from '../components/device-code-panel';
import { SecretField } from '../components/secret-field';
import { Button } from '../components/ui/button';
import { FieldError, Input } from '../components/ui/input';
import { cn } from '../components/ui/utils';
import { ON_YOUR_MAC } from '../remote/on-your-mac';
import { isRemoteRuntime } from '../remote/remote-session';
import type { CodeSignIn, CodeSignInController } from './use-code-sign-in';

const PRESS_CLASS = 'max-sm:h-touch max-sm:px-[16px] max-sm:text-[15px]';
const FORM_CLASS =
  'flex min-w-0 items-center gap-[8px] max-sm:flex-wrap max-sm:justify-end [&_[data-field]]:min-w-0 [&_[data-field]]:flex-1 max-sm:[&_[data-field]]:basis-full';
const NOTE_CLASS =
  'text-[13px] leading-[18px] text-muted-foreground max-sm:text-[14px] max-sm:leading-[20px]';

function tokenPage(server: string): string {
  return `https://${server}/-/user_settings/personal_access_tokens?name=Geniro&scopes=api,write_repository`;
}

/** What a running sign-in asks for now, drawn in place under the row that started it: the server, the one-time code, an access token, or why it ended. */
export function CodeSignInSteps({
  controller,
  signIn,
  className,
}: {
  controller: CodeSignInController;
  signIn: CodeSignIn;
  className?: string;
}): React.JSX.Element {
  const { stage, server } = signIn;
  const site = signIn.place.host === 'github' ? 'GitHub' : (server ?? 'GitLab');
  switch (stage.kind) {
    case 'server':
      return (
        <ServerForm
          error={signIn.error}
          onSubmit={controller.chooseServer}
          onCancel={controller.cancel}
          className={className}
        />
      );
    case 'code':
      return (
        <DeviceCodePanel
          className={className}
          site={site}
          note={
            signIn.place.host === 'github'
              ? 'Enter this code on GitHub. It asks which account to use.'
              : `Enter this code on ${site}.`
          }
          code={stage.session?.code ?? null}
          url={stage.session?.url ?? null}
          status={
            stage.finishing
              ? 'Signed in. Reading your accounts…'
              : (stage.session?.code ?? null) === null
                ? `Asking ${site} for a code…`
                : `Waiting for ${site}…`
          }
          finishing={stage.finishing}
          onCancel={controller.cancel}
        />
      );
    case 'token':
      return (
        <TokenForm
          server={server ?? ''}
          busy={stage.busy}
          error={signIn.error}
          onSubmit={controller.submitToken}
          onCancel={controller.cancel}
          className={className}
        />
      );
    case 'ended':
      return (
        <div
          role="alert"
          data-slot="code-sign-in-ended"
          className={cn(
            'flex min-w-0 flex-wrap items-center gap-[8px]',
            className,
          )}>
          <p
            className={cn(
              'min-w-0 flex-[1_1_200px] text-[13px] leading-[18px] wrap-anywhere max-sm:text-[14px]',
              stage.signedIn ? 'text-attention' : 'text-destructive',
            )}>
            {stage.message}
          </p>
          {stage.signedIn ? null : (
            <Button
              type="button"
              variant="secondary"
              className={PRESS_CLASS}
              onClick={controller.retry}>
              Try again
            </Button>
          )}
          <Button
            type="button"
            variant={stage.signedIn ? 'secondary' : 'ghost'}
            className={PRESS_CLASS}
            onClick={controller.cancel}>
            {stage.signedIn ? 'Got it' : 'Cancel'}
          </Button>
        </div>
      );
  }
}

function ServerForm({
  error,
  onSubmit,
  onCancel,
  className,
}: {
  error: string | null;
  onSubmit: (typed: string) => void;
  onCancel: () => void;
  className?: string;
}): React.JSX.Element {
  const [server, setServer] = useState('gitlab.com');
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => {
    field.current?.focus({ preventScroll: true });
    field.current?.select();
  }, []);
  return (
    <form
      noValidate
      data-slot="code-server-form"
      className={cn('flex min-w-0 flex-col', className)}
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit(server);
      }}>
      <div className={FORM_CLASS}>
        <span data-field="">
          <Input
            ref={field}
            type="text"
            inputMode="url"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            aria-label="GitLab server"
            aria-invalid={error !== null}
            aria-describedby="code-server-error"
            value={server}
            onChange={(event) => setServer(event.target.value)}
          />
        </span>
        <Button type="submit" className={PRESS_CLASS}>
          Continue
        </Button>
        <Button
          type="button"
          variant="ghost"
          className={PRESS_CLASS}
          onClick={onCancel}>
          Cancel
        </Button>
      </div>
      <FieldError id="code-server-error">{error}</FieldError>
    </form>
  );
}

function TokenForm({
  server,
  busy,
  error,
  onSubmit,
  onCancel,
  className,
}: {
  server: string;
  busy: boolean;
  error: string | null;
  onSubmit: (token: string) => void;
  onCancel: () => void;
  className?: string;
}): React.JSX.Element {
  const [token, setToken] = useState('');
  const remote = isRemoteRuntime();
  const cancel = (
    <Button
      type="button"
      variant="ghost"
      className={PRESS_CLASS}
      disabled={busy}
      onClick={onCancel}>
      Cancel
    </Button>
  );
  if (remote) {
    return (
      <div
        data-slot="code-token-on-mac"
        className={cn('flex min-w-0 items-center gap-[8px]', className)}>
        <p className={cn(NOTE_CLASS, 'min-w-0 flex-1')}>
          This server signs in with an access token. Add it{' '}
          {ON_YOUR_MAC.toLowerCase()}.
        </p>
        {cancel}
      </div>
    );
  }
  return (
    <form
      noValidate
      data-slot="code-token-form"
      className={cn('flex min-w-0 flex-col gap-[8px]', className)}
      onSubmit={(event) => {
        event.preventDefault();
        if (token.trim() !== '' && !busy) {
          onSubmit(token.trim());
        }
      }}>
      <div className="flex min-w-0 flex-wrap items-center gap-x-[10px]">
        <p className={NOTE_CLASS}>This server signs in with an access token.</p>
        <Button
          type="button"
          variant="ghost"
          title={`Opens ${server} in your browser, on the page that makes a token.`}
          onClick={() => window.open(tokenPage(server), '_blank')}>
          <ExternalLink aria-hidden="true" />
          Create one
        </Button>
      </div>
      <div>
        <div className={cn(FORM_CLASS, 'items-start')}>
          <span data-field="">
            <SecretField
              autoFocus
              caption={null}
              aria-label={`Access token for ${server}`}
              aria-invalid={error !== null}
              aria-describedby="code-token-error"
              placeholder="Paste the token"
              value={token}
              onChange={(event) => setToken(event.target.value)}
            />
          </span>
          <Button
            type="submit"
            className={PRESS_CLASS}
            busy={busy}
            disabled={token.trim() === ''}>
            Sign in
          </Button>
          {cancel}
        </div>
        <FieldError id="code-token-error">{error}</FieldError>
      </div>
    </form>
  );
}
