import { useState } from 'react';

import { McpClientIdDialog } from './mcp-client-id-dialog';
import { McpStatusWord } from './mcp-status-word';
import { Button } from './ui/button';
import { cn } from './ui/utils';
import {
  type McpSignIn,
  type McpSignInClient,
  signInWords,
  useMcpSignIn,
} from './use-mcp-sign-in';

export type { McpSignInClient };

/**
 * What a running sign-in offers in its phase: open the provider's page again,
 * set the client the provider wants (in its own dialog), try again, cancel.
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
      {phase.kind === 'client' ? (
        <Button
          type="button"
          size="sm"
          title="Register Geniro with the provider and paste its client ID"
          onClick={() => setClientOpen(true)}>
          Set client ID
        </Button>
      ) : null}
      {phase.kind === 'failed' || phase.kind === 'expired' ? (
        <Button
          type="button"
          variant="secondary"
          size="sm"
          title="Start the sign-in again"
          onClick={signIn.retry}>
          Try again
        </Button>
      ) : null}
      <Button
        type="button"
        variant="ghost"
        size="sm"
        title="Stop this sign-in"
        onClick={onCancel}>
        Cancel
      </Button>
      {clientOpen && phase.kind === 'client' ? (
        <McpClientIdDialog
          name={name}
          required={phase.required}
          redirectUri={phase.redirectUri}
          onSave={signIn.saveClient}
          onClose={() => setClientOpen(false)}
        />
      ) : null}
    </>
  );
}

/**
 * A remote server's sign-in as a compact block under the server it started
 * from: its state, why, and what it offers. The sign-in starts as the block
 * mounts.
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
  const words = signInWords(signIn.phase, name);
  return (
    <div
      data-slot="mcp-sign-in-panel"
      className={cn(
        'flex min-w-0 flex-col gap-[6px] text-[12.5px]',
        className,
      )}>
      <McpStatusWord tone={words.tone} word={words.word} />
      <p
        data-slot="mcp-sign-in-headline"
        className={cn(
          'leading-[1.45] break-words',
          words.whyBad ? 'text-destructive' : 'text-muted-foreground',
        )}>
        {words.why}
      </p>
      <div className="flex flex-wrap items-center gap-[6px]">
        <McpSignInActions signIn={signIn} name={name} onCancel={onCancel} />
      </div>
    </div>
  );
}
