/** Whether `codex --version` names a version before `wanted`; one that cannot be read is not called old. */
export function isOlderCodex(line: string | null, wanted: string): boolean {
  const said = /\d+\.\d+\.\d+/.exec(line ?? '')?.[0];
  return (
    said !== undefined &&
    said.localeCompare(wanted, 'en', { numeric: true }) < 0
  );
}
