import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/**
 * A temp directory of the run's own: every `tmpdir()` a spec or the code under
 * test reaches lands in it, and it goes with the run, so nothing a suite leaves
 * behind stays in the system one.
 */
export default function isolateTmpdir(): () => void {
  const previous = process.env.TMPDIR;
  const dir = mkdtempSync(join(tmpdir(), 'geniro-test-'));
  process.env.TMPDIR = dir;
  return () => {
    if (previous === undefined) {
      delete process.env.TMPDIR;
    } else {
      process.env.TMPDIR = previous;
    }
    rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
  };
}
