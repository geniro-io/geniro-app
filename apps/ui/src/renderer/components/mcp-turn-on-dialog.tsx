import { ConfirmDialog } from './confirm-dialog';

/**
 * Asks before a switch on a project's page or in a member window turns on a
 * connection that is off in Geniro: the one switch it flips is Geniro's own.
 */
export function McpTurnOnDialog({
  name,
  scope,
  onCancel,
  onConfirm,
}: {
  name: string;
  /** A global server turns on in every project; a project's own, in its project; a connection of the agent app's account, for every agent. */
  scope: 'global' | 'project' | 'account';
  onCancel: () => void;
  onConfirm: () => void;
}): React.JSX.Element {
  const words =
    scope === 'account'
      ? `${name} is off for every agent now. Turning it on here turns it on for all of them; an agent that switched it off itself keeps it off.`
      : `${name} is off everywhere now. Turning it on here turns it on in ${scope === 'global' ? 'every project' : 'this project'}; a project or agent that switched it off keeps it off.`;
  return (
    <ConfirmDialog
      open
      title={`Turn ${name} on?`}
      confirmLabel="Turn on"
      busyLabel="Turning on…"
      confirmVariant="default"
      onCancel={onCancel}
      onConfirm={onConfirm}>
      {words}
    </ConfirmDialog>
  );
}
