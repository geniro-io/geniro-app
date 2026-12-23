/**
 * Printed as a boot step completes: proof a start is still moving, which the
 * desktop app answers with a fresh start deadline.
 *
 * TWIN PARSER: `DAEMON_BOOTING_PREFIX` in `apps/ui/src/main/daemon-pidfile.ts`.
 */
export const BOOTING_LINE_PREFIX = 'GENIRO_DAEMON_BOOTING';

export function reportBootStep(step: string): void {
  process.stdout.write(`${BOOTING_LINE_PREFIX} ${step}\n`);
}
