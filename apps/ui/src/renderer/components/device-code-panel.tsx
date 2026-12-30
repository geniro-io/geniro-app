import { ExternalLink } from 'lucide-react';
import { useEffect, useRef } from 'react';

import { writeClipboard } from '../clipboard';
import { CopyButton } from './copy-button';
import { Button } from './ui/button';
import { Skeleton } from './ui/skeleton';
import { Spinner } from './ui/spinner';
import { cn } from './ui/utils';

/**
 * A sign-in by a one-time code: the code to type on the site, the press that
 * copies it and opens the site's page, and Cancel. The browser opens on the
 * user's press alone, on the device they hold. The panel keeps its size while
 * the code is still being asked for.
 */
export function DeviceCodePanel({
  site,
  note,
  code,
  url,
  status,
  finishing = false,
  onCancel,
  className,
}: {
  /** What the page is called on the button: GitHub, gitlab.example.com. */
  site: string;
  /** What to do with the code. */
  note: string;
  /** Null until the site has given one. */
  code: string | null;
  url: string | null;
  /** What it waits for now. */
  status: string;
  /** The site has accepted the code: nothing is left to press. */
  finishing?: boolean;
  onCancel: () => void;
  className?: string;
}): React.JSX.Element {
  const open = useRef<HTMLButtonElement>(null);
  const ready = code !== null && url !== null && !finishing;
  useEffect(() => {
    if (ready) {
      open.current?.focus({ preventScroll: true });
    }
  }, [ready]);
  return (
    <div
      data-slot="device-code-panel"
      className={cn(
        'flex min-w-0 flex-col gap-[10px] rounded-card bg-background p-[16px] max-sm:p-[14px]',
        className,
      )}>
      <p className="text-[13px] leading-[18px] text-muted-foreground max-sm:text-[14px] max-sm:leading-[20px]">
        {note}
      </p>
      <div className="flex h-[32px] items-center gap-[10px]">
        {code === null ? (
          <Skeleton className="h-[24px] w-[146px]" />
        ) : (
          <>
            <span
              data-slot="device-code"
              className="min-w-0 truncate font-mono text-[24px] leading-[32px] font-bold tracking-[0.02em] select-all">
              {code}
            </span>
            <CopyButton
              text={code}
              label="Copy the code"
              className="max-sm:hidden"
            />
          </>
        )}
      </div>
      <div className="flex min-w-0 flex-wrap items-center gap-x-[16px] gap-y-[8px]">
        <Button
          ref={open}
          type="button"
          className="max-w-full max-sm:h-touch max-sm:w-full max-sm:rounded-[11px] max-sm:text-[15px]"
          disabled={!ready}
          onClick={() => {
            if (code !== null && url !== null) {
              // Copied first and in the same press: a phone refuses it later, and the code stays on screen to type.
              void writeClipboard(code).catch(() => undefined);
              window.open(url, '_blank');
            }
          }}>
          <ExternalLink aria-hidden="true" />
          <span className="min-w-0 truncate leading-[20px]">
            Copy code and open {site}
          </span>
        </Button>
        <div className="flex min-w-0 flex-1 items-center gap-[8px]">
          <span
            role="status"
            className="flex min-w-0 flex-1 items-center gap-[8px] text-[13px] leading-[18px] text-muted-foreground">
            <Spinner className="size-[13px] shrink-0" />
            <span className="min-w-0 truncate" title={status}>
              {status}
            </span>
          </span>
          <Button
            type="button"
            variant="ghost"
            className="max-sm:h-touch max-sm:px-[16px] max-sm:text-[15px]"
            disabled={finishing}
            onClick={onCancel}>
            Cancel
          </Button>
        </div>
      </div>
    </div>
  );
}
