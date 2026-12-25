import type {
  CliDetection,
  CliUpdateResult,
  CliUpdateState,
} from '../../shared/contracts';
import { isNewerVersion, leadingVersion } from '../../shared/version';

/**
 * The last run's result while it still says something: a finished update
 * answers for the version it installed, so a check that names a newer one
 * takes it down.
 */
export function standingUpdateResult(
  update: CliUpdateState,
  result: CliUpdateResult | undefined,
): CliUpdateResult | undefined {
  const superseded =
    result?.ok === true &&
    result.version !== null &&
    update.available === true &&
    update.latestVersion !== null &&
    isNewerVersion(
      leadingVersion(update.latestVersion),
      leadingVersion(result.version),
    );
  return superseded ? undefined : result;
}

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
    standingUpdateResult(detection.update, result)?.ok !== true
  );
}
