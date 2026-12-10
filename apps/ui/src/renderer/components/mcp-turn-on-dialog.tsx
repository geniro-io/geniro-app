import { ConfirmDialog } from './confirm-dialog';

/**
 * Asks before a switch on a project's page or in a member window turns on a
 * server that is off in Geniro: the one switch it flips is Geniro's own.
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
      title={`Turn ${name} on in Geniro?`}
      confirmLabel="Turn on"
      busyLabel="Turning on…"
      confirmVariant="default"
      onCancel={onCancel}
      onConfirm={onConfirm}>
      {`${name} is off in Geniro now. Turning it on here turns it on in ${where}; a project or member that switched it off keeps it off.`}
    </ConfirmDialog>
  );
}
