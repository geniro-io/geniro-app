const IPC_PREFIX = /^Error invoking remote method '[^']*': (?:Error: )?/;

/** What main said when it refused a call, without Electron's own wrapping. */
export function ipcErrorText(err: unknown): string {
  return (err instanceof Error ? err.message : String(err)).replace(
    IPC_PREFIX,
    '',
  );
}
