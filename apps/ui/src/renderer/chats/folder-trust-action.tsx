import { useContext, useState } from 'react';

import { ErrorText } from '../components/error-text';
import { Button } from '../components/ui/button';
import { cn } from '../components/ui/utils';
import {
  FolderTrustContext,
  type FolderTrustTarget,
  type UntrustedFolder,
} from './folder-trust';

/**
 * The user's consent to the one folder an agent CLI refused: the press, which
 * starts what was refused once more, and what it changes.
 */
export function FolderTrustAction({
  target,
  folder,
  namesFolder = false,
  className,
}: {
  target: FolderTrustTarget;
  folder: UntrustedFolder;
  /** Where the message beside it may be cut before it names the folder. */
  namesFolder?: boolean;
  className?: string;
}): React.JSX.Element | null {
  const trust = useContext(FolderTrustContext);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (trust === null) {
    return null;
  }
  const press = (): void => {
    setBusy(true);
    setError(null);
    trust
      .trust(target)
      .catch((reason: unknown) =>
        setError(reason instanceof Error ? reason.message : String(reason)),
      )
      .finally(() => setBusy(false));
  };
  return (
    <div
      data-slot="folder-trust"
      className={cn(
        'flex min-w-0 flex-wrap items-center gap-x-[10px] gap-y-[6px] text-[12px] text-muted-foreground',
        className,
      )}>
      <Button
        type="button"
        variant="outline"
        size="sm"
        busy={busy}
        title={`${folder.press} and try again`}
        onClick={press}
        className="max-sm:h-touch max-sm:w-full max-sm:rounded-[11px] max-w-full max-sm:text-[15px]">
        <span className="min-w-0 truncate leading-normal">{folder.press}</span>
      </Button>
      <div className="flex min-w-0 flex-1 flex-col gap-[2px] max-sm:basis-full">
        {namesFolder ? (
          <span
            data-slot="folder-trust-path"
            className="type-mono wrap-anywhere">
            {folder.path}
          </span>
        ) : null}
        <span data-slot="folder-trust-note" className="wrap-anywhere">
          {folder.consequence}
        </span>
      </div>
      {error === null ? null : (
        <ErrorText className="basis-full text-[12px]">{error}</ErrorText>
      )}
    </div>
  );
}

/** {@link FolderTrustAction} for a failed call, or nothing once it needs no trust. */
export function CallFolderTrustAction({
  callId,
  ...rest
}: {
  callId: string;
  namesFolder?: boolean;
  className?: string;
}): React.JSX.Element | null {
  const refused = useContext(FolderTrustContext)?.calls.find(
    (call) => call.callId === callId,
  );
  return refused === undefined ? null : (
    <FolderTrustAction
      target={{ kind: 'call', callId, memberId: refused.memberId }}
      folder={refused.folder}
      {...rest}
    />
  );
}
