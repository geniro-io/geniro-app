import { useState } from 'react';

import { describeDaemonError } from '../daemon-api';
import { CopyButton } from './copy-button';
import { SecretField } from './secret-field';
import { Button } from './ui/button';
import { Dialog } from './ui/dialog';
import { FieldError, Input } from './ui/input';

function Step({
  n,
  label,
  htmlFor,
}: {
  n: number;
  label: string;
  htmlFor?: string;
}): React.JSX.Element {
  return (
    <label
      htmlFor={htmlFor}
      className="flex items-center gap-[8px] text-[12.5px] font-medium">
      <span
        aria-hidden="true"
        className="grid size-[20px] shrink-0 place-items-center rounded-full bg-accent text-[11.5px] font-semibold">
        {n}
      </span>
      {label}
    </label>
  );
}

/**
 * The client a provider wants registered before anyone signs in: the return
 * address to give it, the client ID it gives back, and its secret when it
 * gave one. Save signs in with that client at once.
 */
export function McpClientIdDialog({
  name,
  required,
  redirectUri,
  onSave,
  onClose,
}: {
  name: string;
  /** Why the provider wants a client, in the daemon's words. */
  required: string;
  redirectUri: string;
  onSave: (clientId: string, clientSecret: string | null) => Promise<void>;
  onClose: () => void;
}): React.JSX.Element {
  const [clientId, setClientId] = useState('');
  const [clientSecret, setClientSecret] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const id = clientId.trim();

  const save = (): void => {
    if (id === '' || busy) {
      return;
    }
    setBusy(true);
    setError(null);
    onSave(id, clientSecret === '' ? null : clientSecret)
      .then(() => onClose())
      .catch((err: unknown) => setError(describeDaemonError(err)))
      .finally(() => setBusy(false));
  };

  return (
    <Dialog
      open
      onClose={onClose}
      closeHeld={busy}
      title={`Sign in to ${name}`}
      className="max-w-[520px]">
      <form
        data-slot="mcp-client-id-dialog"
        className="flex flex-col gap-[14px]"
        onSubmit={(event) => {
          event.preventDefault();
          save();
        }}>
        <p className="text-[13px] leading-[1.5] text-muted-foreground">
          {required}
        </p>
        <div className="flex flex-col gap-[6px]">
          <Step n={1} label="Give the provider this return address" />
          <div className="flex min-w-0 items-center gap-[8px] rounded-lg bg-card py-[6px] pr-[6px] pl-[10px] shadow-[inset_0_0_0_1px_var(--border)]">
            <code className="min-w-0 flex-1 font-mono text-[12px] leading-[1.5] break-all">
              {redirectUri}
            </code>
            <CopyButton
              text={redirectUri}
              label="Copy"
              showLabel
              aria-label="Copy return address"
              title="Copy return address"
              className="shrink-0"
            />
          </div>
        </div>
        <div className="flex flex-col gap-[6px]">
          <Step n={2} label="Paste the client ID" htmlFor="mcp-client-id" />
          <Input
            id="mcp-client-id"
            aria-label="Client ID"
            autoComplete="off"
            spellCheck={false}
            value={clientId}
            onChange={(event) => setClientId(event.target.value)}
          />
        </div>
        <div className="flex flex-col gap-[6px]">
          <label
            htmlFor="mcp-client-secret"
            className="text-[12.5px] font-medium">
            Client secret{' '}
            <span className="font-normal text-muted-foreground">
              — only if the provider gave you one
            </span>
          </label>
          <SecretField
            id="mcp-client-secret"
            aria-label="Client secret (optional)"
            placeholder="Optional"
            caption="Both are stored safely on your Mac"
            value={clientSecret}
            onChange={(event) => setClientSecret(event.target.value)}
          />
        </div>
        <FieldError className="mt-0">{error}</FieldError>
        <div data-keyboard-actions="" className="flex justify-end gap-[8px]">
          <Button
            type="button"
            variant="ghost"
            disabled={busy}
            onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" busy={busy} disabled={id === ''}>
            Save and sign in
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
