import type { ComponentProps } from 'react';

import { ConfirmActionButton } from '../components/confirm-action-button';

/** The user's Stop call, asked first wherever it stands: the message box's square and a stalled call's word. */
export function StopCallButton({
  callee,
  caller,
  onStop,
  ...button
}: Pick<
  ComponentProps<typeof ConfirmActionButton>,
  'variant' | 'size' | 'className' | 'disabled' | 'children' | 'aria-label'
> & {
  callee: string;
  caller: string | null;
  onStop: () => Promise<void>;
}): React.JSX.Element {
  const told = caller ?? 'the agent that called it';
  return (
    <ConfirmActionButton
      data-slot="call-stop"
      title={`Stop this call. ${callee} is stopped and ${told} is told`}
      question={`Stop ${callee}’s call?`}
      description={`${callee} stops what it is doing, and ${told} is told the call was stopped by you. Work it already did stays.`}
      confirmLabel="Stop call"
      busyLabel="Stopping…"
      confirmVariant="destructive"
      onConfirm={onStop}
      {...button}
    />
  );
}
