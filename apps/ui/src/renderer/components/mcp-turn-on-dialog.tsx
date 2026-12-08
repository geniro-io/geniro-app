import { ConfirmDialog } from './confirm-dialog';

/**
 * Asks before a switch on a project's page or in a member window turns on a
 * server that is off for every agent: the one switch it flips is the global one.
 */
export function McpTurnOnDialog({
  name,
  scope,
  onCancel,
  onConfirm,
}: {
  name: string;
  /** A global server turns on in every project; a project's own, in its project. */
  scope: 'global' | 'project';
  onCancel: () => void;
  onConfirm: () => void;
}): React.JSX.Element {
  const where = scope === 'global' ? 'every project' : 'this project';
  return (
    <ConfirmDialog
      open
      title={`Turn ${name} on for ${where}?`}
      confirmLabel="Turn on"
      busyLabel="Turning on…"
      confirmVariant="default"
      onCancel={onCancel}
      onConfirm={onConfirm}>
      {`${name} is off for every agent now. Turning it on here turns it on in ${where}; a project or member that switched it off keeps it off.`}
    </ConfirmDialog>
  );
}
