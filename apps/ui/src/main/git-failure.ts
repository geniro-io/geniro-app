const LFS_DOWNLOAD =
  /^Error downloading object: (.+) \([0-9a-f]+\): Smudge error: Error downloading .+? \([0-9a-f]{64}\): (.+)$/;

/**
 * git-lfs's line on a file it could not download, as the file and the reason:
 * whole, its object ids push the reason out of sight.
 */
function lfsFailure(line: string): string | undefined {
  const [, name, reason] = LFS_DOWNLOAD.exec(line) ?? [];
  return name === undefined
    ? undefined
    : `Git LFS could not download ${name}: ${reason!.replace(/[0-9a-f]{64}/g, (oid) => oid.slice(0, 10))}`;
}

/**
 * The one line of a failed git call worth showing a user.
 *
 * Not stderr's FIRST line: git writes progress there before it fails —
 * `worktree add` opens with "Preparing worktree (checking out '…')" and only
 * then prints the `fatal:` that says why — so the first line reads like a
 * status message and hides the cause. The first `fatal:`/`error:` line is the
 * cause; without one, the last line git wrote is the nearest thing to it.
 * git-lfs says why a file could not be downloaded in a line of its own, before
 * git's, which says only that the filter failed.
 *
 * `fallback` when the failure carries no stderr at all (git missing, a
 * timeout's kill, a non-exec error).
 */
export function gitFailureLine(error: unknown, fallback: string): string {
  const stderr =
    error instanceof Error && 'stderr' in error
      ? String((error as { stderr: unknown }).stderr)
      : '';
  const lines = stderr
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '');
  return (
    lines.map(lfsFailure).find((line) => line !== undefined) ??
    lines.find((line) => /^(fatal|error):/.test(line)) ??
    lines.at(-1) ??
    fallback
  );
}
