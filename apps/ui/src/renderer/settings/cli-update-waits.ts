import type { CliDetection, CliUpdateResult } from '../../shared/contracts';

/**
 * Whether a CLI's update waits for the user: its check says a newer version
 * exists, no update of it runs now, and its last finished update did not
 * succeed. The Settings count and the row's dot both read this one answer.
 */
export function cliUpdateWaits(
  detection: CliDetection,
  updating: boolean,
  result: CliUpdateResult | undefined,
): boolean {
  return (
    detection.found &&
    detection.update.available === true &&
    !updating &&
    result?.ok !== true
  );
}
