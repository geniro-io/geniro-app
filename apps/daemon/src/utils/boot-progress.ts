/**
 * Printed as a boot step completes: proof a start is still moving, which the
 * desktop app answers with a fresh start deadline — once per step, for a step
 * further on than any it has heard.
 *
 * TWIN PARSER: `DAEMON_BOOTING_PREFIX` and `DAEMON_BOOT_STEPS` in
 * `apps/ui/src/main/daemon-pidfile.ts`.
 */
export const BOOTING_LINE_PREFIX = 'GENIRO_DAEMON_BOOTING';

/** Every step a boot reports, in the order it passes them. */
export const BOOT_STEPS = [
  'locked',
  'modules',
  'migrations',
  'schema',
  'compaction',
  'text-indexes',
  'interrupted-runs',
  'team-ledger',
] as const;

export function reportBootStep(step: (typeof BOOT_STEPS)[number]): void {
  process.stdout.write(`${BOOTING_LINE_PREFIX} ${step}\n`);
}
