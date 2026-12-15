import type React from 'react';

import { CopyableDetails, DetailsToggle } from '../components/error-details';
import { cn } from '../components/ui/utils';
import type { PlainError } from './call-error';
import { useThreadFlag } from './thread-ui-memory';

/**
 * Why something failed, in words, with the raw text behind Details. Two items
 * of a wrapping row: the opened text takes a line of its own.
 */
export function ErrorReason({
  error,
  slot,
  state,
  memoryKey,
  className,
}: {
  error: PlainError;
  slot: string;
  state?: string;
  /** Where the opened Details are remembered within the thread. */
  memoryKey?: string;
  className?: string;
}): React.JSX.Element {
  const [open, setOpen] = useThreadFlag(memoryKey, false);
  return (
    <>
      <span
        data-slot={slot}
        data-state={state}
        className={cn('min-w-0 wrap-anywhere', className)}>
        {error.text}
        {error.detail === null ? null : (
          <>
            {' '}
            <DetailsToggle
              data-slot={`${slot}-details`}
              open={open}
              onClick={() => setOpen((was) => !was)}
            />
          </>
        )}
      </span>
      {error.detail !== null && open ? (
        <div className="min-w-0 basis-full">
          <CopyableDetails
            text={error.detail}
            slot={`${slot}-detail`}
            textClassName="text-[12px]"
          />
        </div>
      ) : null}
    </>
  );
}
