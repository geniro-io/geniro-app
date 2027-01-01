import { useState } from 'react';

import { McpClientIdDialog } from './mcp-client-id-dialog';
import { McpStatusWord } from './mcp-status-word';
import { Button } from './ui/button';
import { cn } from './ui/utils';
import {
  CLIENT_ID_NEEDED,
  isRunningPhase,
  type McpSignIn,
  type McpSignInClient,
  type McpSignInPhase,
  signInEndedLine,
  signInWords,
  useMcpSignIn,
} from './use-mcp-sign-in';

export type { McpSignInClient };

function clientSetupOf(
  phase: McpSignInPhase,
): { required: string; redirectUri: string } | null {
  switch (phase.kind) {
    case 'client':
      return { required: phase.required, redirectUri: phase.redirectUri };
    case 'failed':
      return phase.problem !== 'client' || phase.redirectUri === null
        ? null
        : { required: CLIENT_ID_NEEDED, redirectUri: phase.redirectUri };
    default:
      return null;
  }
}

/**
 * What a sign-in offers in its phase: open the provider's page again, set the
 * client the provider wants (in its own dialog, only when it refused Geniro as
 * a client), try again, cancel. Cancel
 * stops a sign-in the daemon waits on before it closes.
 */
export function McpSignInActions({
  signIn,
  name,
  onCancel,
}: {
  signIn: McpSignIn;
  name: string;
  onCancel: () => void;
}): React.JSX.Element {
  const [clientOpen, setClientOpen] = useState(false);
  const { phase } = signIn;
  const clientSetup = clientSetupOf(phase);
  const stop = (): void => {
    void signIn.cancel().then((stopped) => {
      if (stopped) {
        onCancel();
      }
    });
  };
  return (
    <>
      {phase.kind === 'waiting' ? (
        <Button
          type="button"
          variant="secondary"
          size="sm"
          title="Open the provider’s sign-in page again"
          onClick={signIn.openAgain}>
          Open the page again
        </Button>
      ) : null}
      {clientSetup === null ? null : (
        <Button
          type="button"
          size="sm"
          title="Register Geniro with the provider and paste its client ID"
          onClick={() => setClientOpen(true)}>
          Set client ID
        </Button>
      )}
      {phase.kind === 'failed' || phase.kind === 'expired' ? (
        <Button
          type="button"
          variant="secondary"
          size="sm"
          title="Start the sign-in again"
          onClick={signIn.retry}>
          {phase.kind === 'failed' && phase.problem === 'keychain'
            ? 'Sign in again'
            : 'Try again'}
        </Button>
      ) : null}
      <Button
        type="button"
        variant="ghost"
        size="sm"
        title="Stop this sign-in"
        onClick={(event) => {
          // Cancel takes the place of the button that started the sign-in.
          if (event.detail <= 1) {
            stop();
          }
        }}>
        Cancel
      </Button>
      {clientOpen && clientSetup !== null ? (
        <McpClientIdDialog
          name={name}
          required={clientSetup.required}
          redirectUri={clientSetup.redirectUri}
          onSave={signIn.saveClient}
          onClose={() => setClientOpen(false)}
        />
      ) : null}
    </>
  );
}

export function McpSignInOnMac(): React.JSX.Element {
  return (
    <span
      data-slot="mcp-sign-in-on-mac"
      className="text-[12.5px] text-muted-foreground">
      Sign in on your Mac
    </span>
  );
}

/**
 * A remote server's sign-in as a compact block under the server it started
 * from: while it runs, its state and why; once it has ended, why it did not
 * finish; and what it offers. The sign-in starts as the block mounts.
 */
export function McpSignInPanel({
  api,
  scope,
  name,
  onDone,
  onCancel,
  className,
}: {
  api: McpSignInClient;
  /** The server's registry scope: `global` or its project's id. */
  scope: string;
  name: string;
  /** The server is signed in: the caller closes the block and reads the list again. */
  onDone: () => void;
  onCancel: () => void;
  className?: string;
}): React.JSX.Element {
  const signIn = useMcpSignIn({ api, scope, name, onDone });
  const { phase } = signIn;
  const words = isRunningPhase(phase) ? signInWords(phase, name) : null;
  const ended = signInEndedLine(phase);
  return (
    <div
      data-slot="mcp-sign-in-panel"
      className={cn(
        'flex min-w-0 flex-col gap-[6px] text-[12.5px]',
        className,
      )}>
      {words === null ? null : (
        <>
          <McpStatusWord tone={words.tone} word={words.word} />
          <p
            data-slot="mcp-sign-in-headline"
            className="leading-[1.45] break-words text-muted-foreground">
            {words.why}
          </p>
        </>
      )}
      {ended === null ? null : (
        <p
          data-slot="mcp-sign-in-headline"
          className={cn(
            'leading-[1.45] break-words',
            ended.bad ? 'text-destructive' : 'text-muted-foreground',
          )}>
          {ended.text}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-[6px]">
        <McpSignInActions signIn={signIn} name={name} onCancel={onCancel} />
      </div>
    </div>
  );
}
