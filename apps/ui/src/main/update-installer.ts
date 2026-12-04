import { execFile } from 'node:child_process';
import { constants } from 'node:fs';
import {
  access,
  mkdir,
  mkdtemp,
  readdir,
  rename,
  rm,
  stat,
  statfs,
} from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import { promisify } from 'node:util';

import { UpdateFailureError } from '../shared/update-failure';
import { isNewerVersion } from '../shared/version';
import {
  type DownloadProgress,
  downloadTo,
  fetchText,
  parseChecksums,
} from './download';
import type { LatestRelease } from './updater';

/**
 * Replace this app's own bundle with a newer release.
 *
 * The sequence is `scripts/install.sh`'s, moved in-process so the app can do it
 * itself: download the release zip, verify it against the published
 * SHA256SUMS.txt, unpack with `ditto`, swap the `.app` and strip quarantine.
 * Nothing here decides WHEN — that is `update-service.ts`.
 *
 * Two rules the shape of this file exists to enforce:
 *
 * 1. **A missing checksum is a refusal, not a warning.** The app is signed but
 *    not notarized, so Gatekeeper validates nothing on the way in and the
 *    running app validates nothing on the way out. The published digest is the
 *    only link
 *    between the release that was built and the code about to execute as the
 *    user. `install.sh` degrades to TLS-only with a warning because a human is
 *    watching it; nobody is watching this.
 * 2. **The old bundle is moved aside, never deleted first.** Every failure
 *    after that point puts it back, so an update that dies mid-copy costs the
 *    user a message rather than their installed app.
 */

const execFileAsync = promisify(execFile);

/** Absolute paths — these run as this user, and PATH is not ours to trust. */
const DITTO = '/usr/bin/ditto';
const XATTR = '/usr/bin/xattr';

/**
 * No bytes for this long aborts the download. A stall budget rather than a
 * total: the archive is ~276MB (v1.393.0), and any total short enough to catch
 * a dead connection fails every slow one that is still moving.
 */
const DOWNLOAD_STALL_MS = 2 * 60_000;

/**
 * How much bigger the unpacked bundle is than its zip — measured on v1.393.0:
 * 276MB archive, 831MB `Geniro.app`. The unpack and the staged copy each take
 * that much.
 */
const UNPACKED_TO_ARCHIVE = 3.1;

/**
 * Removing a freshly-written `.app` tree races macOS itself.
 *
 * REPORTED: `ENOTEMPTY: directory not empty, rmdir '…/update-1eJcO3/unpacked/
 * Geniro.app/Contents/Resources'`. A bundle that has just been unpacked into
 * Application Support is exactly what Spotlight's importers open, and a file
 * appearing under a directory between its own emptying and its `rmdir` is what
 * that error IS. `fs.rm` retries precisely this class (EBUSY / EMFILE / ENFILE /
 * ENOTEMPTY / EPERM) when asked to, and asks for nothing by default —
 * `maxRetries` is 0.
 *
 * Retrying is the cheap half of the fix. The half that matters is that a
 * cleanup failure is not an install failure at all — see {@link discard}.
 */
const RM_RETRIES = 5;
const RM_RETRY_DELAY_MS = 100;

/**
 * How many deletions are currently running with asar support switched off.
 *
 * `process.noAsar` is a single global flag, and the sweep deletes its trees
 * concurrently — so the first one to finish must not switch the flag back on
 * under the others. Counted rather than set-and-restore per call for exactly
 * that reason.
 */
let asarSuspended = 0;

/**
 * Run a filesystem deletion with Electron's asar support switched OFF.
 *
 * MEASURED, electron 42.5.1 vs node 24.14.0, on a tree holding one 111KB
 * `app.asar`:
 *
 * | runtime  | `lstat(app.asar).isDirectory()` | `fs.rm(tree, {recursive})` |
 * |----------|---------------------------------|----------------------------|
 * | node     | `false`                         | resolved in **1ms**        |
 * | electron | `true`                          | **still running at 30s**   |
 *
 * That difference is the whole bug. Electron patches `fs` so a path INSIDE an
 * archive resolves — which is what makes `require('…/app.asar/main.js')` work —
 * and the archive itself therefore stats as a directory. `fs.rm({recursive})`
 * believes it, walks into the archive's virtual contents, and tries to unlink
 * tens of thousands of entries that do not exist on disk, retrying each one
 * {@link RM_RETRIES} times with a backoff. It does not fail; it does not
 * finish.
 *
 * REPORTED as an update that installs "endlessly" — the loader never ends. It
 * never ended because {@link installUpdate}'s cleanup never returned, so the
 * install never resolved and the phase never left `installing`, on an update
 * whose bundle was already swapped in and working. The same call in the launch
 * sweep is why a user had `Geniro.app.old-*` eroded down to exactly its two
 * `.asar` files: every real file around them was deleted, and the walk then
 * disappeared into the archive.
 *
 * Node-environment tests cannot see any of this — the UI suite runs under node,
 * where the same code is the 1ms row. So the pin in the spec is on the FLAG,
 * which is the part that behaves identically in both.
 */
async function withoutAsar<T>(run: () => Promise<T>): Promise<T> {
  if (asarSuspended++ === 0) {
    process.noAsar = true;
  }
  try {
    return await run();
  } finally {
    if (--asarSuspended === 0) {
      process.noAsar = false;
    }
  }
}

/** `fs.rm`, with this file's retry policy and no asar layer under it. */
function removeTree(path: string): Promise<void> {
  return withoutAsar(() =>
    rm(path, {
      recursive: true,
      force: true,
      maxRetries: RM_RETRIES,
      retryDelay: RM_RETRY_DELAY_MS,
    }),
  );
}

/**
 * The three names an update writes beside the things it is replacing.
 *
 * Declared once because they are read by two parties that must agree: the code
 * that CREATES them ({@link stageUpdate}'s `mkdtemp` and staged bundle,
 * {@link applyStagedUpdate}'s backup) and the code that later finds them again
 * to remove them ({@link sweepUpdateDebris}). A prefix that drifts on one side
 * is a sweeper that silently stops matching anything — which is exactly how
 * four dead trees came to sit in a user's Application Support and beside their
 * app.
 */
const SCRATCH_PREFIX = 'update-';
const BACKUP_SUFFIX = '.old-';
const STAGED_SUFFIX = '.new-';
/**
 * `<workDir>/partial-<version>/` holds a download until it is staged, so a retry
 * after any later failure reuses the bytes; another version's is removed.
 */
const PARTIAL_PREFIX = 'partial-';

/**
 * Delete a tree we own, and never let the deletion be the thing that fails.
 *
 * Every caller here is removing scratch AFTER the outcome is already decided:
 * the new bundle is in place, or the old one has been put back. Left to throw,
 * this step turned a completed update into "The update could not be installed"
 * — the reported error, on an update that had already succeeded, which then
 * skipped the relaunch and left the user on the old code with the new app
 * beside it. Leftovers cost disk; a false failure costs the feature.
 *
 * Answers whether the tree is actually GONE, because one caller reports what it
 * removed and a swallowed failure would otherwise be reported as a removal.
 */
async function discard(path: string): Promise<boolean> {
  try {
    await removeTree(path);
    return true;
  } catch {
    return false;
  }
}

/** How the caller is told about a running download. */
export type InstallProgress = DownloadProgress;

/**
 * Which step of the install is running.
 *
 * The download reports a fraction; the rest cannot (`ditto` gives no progress),
 * so each says only that it has started.
 */
export type InstallStage =
  'downloading' | 'verifying' | 'unpacking' | 'staging';

export interface InstallInput {
  release: LatestRelease;
  /** The `.app` to replace — {@link resolveBundlePath} of this process. */
  bundlePath: string;
  /** A scratch directory the app owns (under userData). */
  workDir: string;
  /**
   * Abandon the install.
   *
   * The service arms a watchdog over every non-terminal phase, and abandoning
   * has to mean CANCELLED rather than merely ignored: a caller that stopped
   * listening while a swap was still running could otherwise be talked into
   * starting a second one over the top of the first. Aborting mid-swap is safe
   * for the same reason every other failure there is — `ditto` rejects, and the
   * backup is renamed back.
   */
  signal?: AbortSignal;
  onStage?: (stage: InstallStage) => void;
  onProgress?: (progress: InstallProgress) => void;
  /** Free bytes on the volume holding a path. Defaults to `statfs`. */
  freeBytes?: (path: string) => Promise<number>;
  stallTimeoutMs?: number;
}

/**
 * The `.app` bundle a running executable belongs to, or null if it is not in
 * one.
 *
 * `process.execPath` inside a packaged app is
 * `…/Geniro.app/Contents/MacOS/Geniro`, so the bundle is three levels up. A
 * translocated path is refused outright: macOS runs a quarantined app from a
 * read-only synthesised mount under `/private/var/folders/.../AppTranslocation`,
 * and "updating" that copy would write to a volume that vanishes at quit while
 * the real app on disk stayed exactly as it was — a silent no-op the user
 * would see as an update that keeps coming back.
 */
export function resolveBundlePath(execPath: string): string | null {
  if (execPath.includes('/AppTranslocation/')) {
    return null;
  }
  const bundle = resolve(execPath, '..', '..', '..');
  return bundle.endsWith('.app') ? bundle : null;
}

/**
 * Can this process replace that bundle?
 *
 * Both the bundle and its parent are checked: the swap renames the old one
 * aside (needs write on the PARENT) and copies the new one in (likewise), and a
 * bundle owned by another account — an app installed by a different user, or by
 * `sudo` — fails on the bundle itself. Answered up front so the UI can offer
 * the brew command instead of an Update button that would fail at the last step.
 */
export async function canWriteBundle(bundlePath: string): Promise<boolean> {
  try {
    await access(dirname(bundlePath), constants.W_OK);
    await access(bundlePath, constants.W_OK);
    return true;
  } catch {
    return false;
  }
}

/**
 * Why this process cannot replace that bundle, or null when it can.
 *
 * A read-only volume (a disk image, a network share) is a place to move the
 * app out of; a permission refusal is the folder's owner or macOS's App
 * Management protection.
 */
export async function bundleWriteProblem(
  bundlePath: string,
): Promise<UpdateFailureError | null> {
  for (const path of [dirname(bundlePath), bundlePath]) {
    try {
      await access(path, constants.W_OK);
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code ?? 'EACCES';
      return new UpdateFailureError(
        code === 'EROFS' ? 'not-installable-location' : 'no-permission',
        `${path} is not writable by this user (${code})`,
        { code, path },
      );
    }
  }
  return null;
}

async function freeBytesOf(path: string): Promise<number> {
  const { bavail, bsize } = await statfs(path);
  return bavail * bsize;
}

async function sizeOf(path: string): Promise<number> {
  try {
    return (await stat(path)).size;
  } catch {
    return 0;
  }
}

async function sameVolume(a: string, b: string): Promise<boolean> {
  try {
    const [left, right] = await Promise.all([stat(a), stat(b)]);
    return left.dev === right.dev;
  } catch {
    return true;
  }
}

/**
 * Refuse before the first byte when a volume cannot hold the update: the rest
 * of the archive and its unpacked copy under `workDir`, the staged bundle
 * beside the app. Skipped when the feed did not say how big the archive is.
 */
async function ensureDiskSpace({
  release,
  bundlePath,
  workDir,
  archive,
  freeBytes,
}: {
  release: LatestRelease;
  bundlePath: string;
  workDir: string;
  archive: string;
  freeBytes: (path: string) => Promise<number>;
}): Promise<void> {
  const size = release.zip.size;
  if (size === null) {
    return;
  }
  const bundleBytes = Math.ceil(size * UNPACKED_TO_ARCHIVE);
  const forWork = Math.max(0, size - (await sizeOf(archive))) + bundleBytes;
  const appDir = dirname(bundlePath);
  const needs: [string, number][] = (await sameVolume(workDir, appDir))
    ? [[workDir, forWork + bundleBytes]]
    : [
        [workDir, forWork],
        [appDir, bundleBytes],
      ];
  for (const [path, needed] of needs) {
    const free = await freeBytes(path);
    if (free < needed) {
      throw new UpdateFailureError(
        'disk-full',
        `the update needs ${needed} bytes on the volume of ${path}, and ${free} are free`,
        { code: 'ENOSPC', path, neededBytes: needed, freeBytes: free },
      );
    }
  }
}

/** Partial downloads of versions no newer than the running one. */
async function outdatedPartials(
  workDir: string,
  currentVersion: string,
): Promise<string[]> {
  const entries = await readdir(workDir).catch(() => [] as string[]);
  return entries
    .filter(
      (name) =>
        name.startsWith(PARTIAL_PREFIX) &&
        !isNewerVersion(name.slice(PARTIAL_PREFIX.length), currentVersion),
    )
    .map((name) => join(workDir, name));
}

/** Partial downloads of any version other than `keep`. */
async function stalePartials(workDir: string, keep: string): Promise<string[]> {
  const entries = await readdir(workDir).catch(() => [] as string[]);
  return entries
    .filter(
      (name) =>
        name.startsWith(PARTIAL_PREFIX) && name !== `${PARTIAL_PREFIX}${keep}`,
    )
    .map((name) => join(workDir, name));
}

/**
 * Scratch directories a previous install left behind.
 *
 * Named-prefix only ({@link SCRATCH_PREFIX}, the `mkdtemp` template below), so
 * this can never reach anything else that shares the work directory.
 * Best-effort by construction: an unreadable work dir is a fresh install's
 * normal state.
 */
async function staleScratch(workDir: string): Promise<string[]> {
  const entries = await readdir(workDir).catch(() => [] as string[]);
  return entries
    .filter((name) => name.startsWith(SCRATCH_PREFIX))
    .map((name) => join(workDir, name));
}

/**
 * What previous updates left beside the app: bundle backups a swap never got
 * to remove, and staged releases a launch never got to put in place.
 *
 * Matched on `<the app's own name>.old-` / `.new-`, so it can only ever name
 * something this file wrote: `Geniro.app` starts with neither, and nor does
 * anything else a user keeps in /Applications. This process's own staging is
 * excluded by name, since it is a release waiting for this launch to quit.
 */
async function staleSiblings(bundlePath: string): Promise<string[]> {
  const parent = dirname(bundlePath);
  const prefixes = [BACKUP_SUFFIX, STAGED_SUFFIX].map(
    (suffix) => `${basename(bundlePath)}${suffix}`,
  );
  const mine = basename(stagedBundlePath(bundlePath));
  const entries = await readdir(parent).catch(() => [] as string[]);
  return entries
    .filter(
      (name) =>
        name !== mine && prefixes.some((prefix) => name.startsWith(prefix)),
    )
    .map((name) => join(parent, name));
}

/**
 * Remove everything a previous update left on disk, and say what was removed.
 *
 * Every kind of the mess, because a user had four trees at once: two scratch
 * trees under `updates/` and two `Geniro.app.old-*` backups beside the app,
 * ~224MB of it, from updates that had SUCCEEDED days earlier. None is a leak
 * in the sequence — the scratch is discarded in a `finally`, the backup on the
 * way out of {@link applyStagedUpdate}, and a staged release is consumed by the
 * quit that applies it — but every removal is deliberately best-effort
 * ({@link discard} swallows), macOS holding a freshly-written bundle open is
 * exactly the case that makes one fail, and a launch that crashed never
 * reaches its quit at all. So the guarantee cannot live inside the install: it
 * is a sweep at LAUNCH, which is the one moment nothing here is running.
 *
 * The returned paths are what the caller logs. A sweep that removes nothing is
 * the normal case and returns an empty array.
 */
export async function sweepUpdateDebris({
  workDir,
  bundlePath,
  currentVersion,
}: {
  workDir: string;
  /** The `.app` being updated — its backups and stagings live beside it. */
  bundlePath: string;
  /** A partial download of this version or an older one can never be installed. */
  currentVersion: string;
}): Promise<string[]> {
  const [scratch, siblings, partials] = await Promise.all([
    staleScratch(workDir),
    staleSiblings(bundlePath),
    outdatedPartials(workDir, currentVersion),
  ]);
  const paths = [...scratch, ...siblings, ...partials];
  const gone = await Promise.all(paths.map(discard));
  // What was REMOVED, not what was attempted. The caller logs this line, and it
  // is the only record a user has of the sweep — a path it names while the
  // directory is still sitting there turns the one diagnostic into a reason to
  // look somewhere else.
  return paths.filter((_, i) => gone[i]);
}

/**
 * Where a verified release waits for this app to stop: beside the running
 * bundle, on the same volume, so putting it in place is a `rename` rather than
 * a copy. Keyed by this process, so a leftover from an earlier launch is never
 * taken for this launch's staging and is swept at the next start instead.
 */
export function stagedBundlePath(bundlePath: string): string {
  return `${bundlePath}${STAGED_SUFFIX}${process.pid}`;
}

/**
 * Download, verify and unpack `release`, and leave it BESIDE the app.
 *
 * It never touches the running bundle, and that is the point. MEASURED on
 * electron 42.5.1: with `app.asar` replaced under a running app, the renderer
 * reads the NEW archive at the OLD archive's offsets — the page's next
 * lazily-imported chunk threw `SyntaxError: Unexpected identifier 'pad'` and a
 * `fetch` of a file returned a slice of a different one, while main's own reads
 * stayed correct (main holds the archive through an fd; the renderer's loader
 * re-opens it by path). Every screen but the chats is a lazy chunk, so the
 * first one opened after a swap fails to parse (`Unexpected token ')'` on
 * Workflows), and the daemon has the same exposure through anything it
 * requires lazily from `Resources/daemon`. So the swap waits for
 * {@link applyStagedUpdate}, at quit.
 *
 * The archive is kept under a per-version folder until it is unpacked, so a
 * retry after a stalled or cut-off download continues from the bytes already
 * on disk instead of starting over.
 */
export async function stageUpdate({
  release,
  bundlePath,
  workDir,
  signal,
  onStage,
  onProgress,
  freeBytes = freeBytesOf,
  stallTimeoutMs = DOWNLOAD_STALL_MS,
}: InstallInput): Promise<void> {
  if (!release.checksums) {
    throw new UpdateFailureError(
      'missing-checksums',
      `release v${release.version} publishes no SHA256SUMS.txt — refusing to install a download nothing can verify`,
    );
  }
  const unwritable = await bundleWriteProblem(bundlePath);
  if (unwritable) {
    throw unwritable;
  }

  await mkdir(workDir, { recursive: true });
  await Promise.all((await staleScratch(workDir)).map(discard));
  await Promise.all(
    (await stalePartials(workDir, release.version)).map(discard),
  );
  const partialDir = join(workDir, `${PARTIAL_PREFIX}${release.version}`);
  await mkdir(partialDir, { recursive: true });
  const archive = join(partialDir, release.zip.name);
  await ensureDiskSpace({ release, bundlePath, workDir, archive, freeBytes });

  const expected = parseChecksums(
    await fetchText(release.checksums.url, signal),
  ).get(release.zip.name);
  if (!expected) {
    throw new UpdateFailureError(
      'missing-checksums',
      `SHA256SUMS.txt carries no entry for ${release.zip.name}`,
    );
  }

  onStage?.('downloading');
  const actual = await downloadTo(release.zip.url, archive, {
    onProgress,
    signal,
    stallTimeoutMs,
    resume: true,
  });
  onStage?.('verifying');
  if (actual !== expected) {
    await discard(partialDir);
    throw new UpdateFailureError(
      'checksum-mismatch',
      `checksum mismatch for ${release.zip.name} — the download does not match the published release`,
      { path: archive },
    );
  }

  const scratch = await mkdtemp(join(workDir, SCRATCH_PREFIX));
  try {
    onStage?.('unpacking');
    // `ditto -x -k` is what unpacks a macOS app archive with its symlinks,
    // resource forks and permissions intact; `unzip` flattens some of them.
    const unpacked = join(scratch, 'unpacked');
    await execFileAsync(DITTO, ['-x', '-k', archive, unpacked], { signal });
    const unpackedBundle = join(unpacked, basename(bundlePath));
    try {
      await access(unpackedBundle, constants.F_OK);
    } catch {
      await discard(partialDir);
      throw new UpdateFailureError(
        'corrupt-archive',
        `${release.zip.name} holds no ${basename(bundlePath)}`,
        { path: archive },
      );
    }

    // Copied beside the app rather than left in the scratch: userData need not
    // be the app's volume, and only a same-volume rename can put the bundle in
    // place at quit without a copy. A leftover of this process's own staging
    // (an earlier attempt the watchdog gave up on) is cleared first, under
    // {@link withoutAsar} — it is a bundle, with an archive to walk into.
    signal?.throwIfAborted();
    onStage?.('staging');
    const staged = stagedBundlePath(bundlePath);
    await removeTree(staged);
    try {
      await execFileAsync(DITTO, [unpackedBundle, staged], { signal });
      // The archive was fetched by this process rather than by a browser, so
      // it carries no quarantine bit — but a future download path might, and
      // the app has no notarization ticket to clear one with. Failure is
      // swallowed for the same reason install.sh's is: nothing to strip is the
      // normal case.
      await execFileAsync(XATTR, ['-dr', 'com.apple.quarantine', staged]).catch(
        () => undefined,
      );
      signal?.throwIfAborted();
    } catch (err) {
      await discard(staged);
      throw err;
    }
    await discard(partialDir);
  } finally {
    await discard(scratch);
  }
}

/**
 * Put the release {@link stageUpdate} left beside the app where the app is.
 *
 * Called at QUIT, once the windows and the daemon are gone, so nothing is
 * reading either bundle while it happens. It is two renames and no copy — the
 * expensive half ran at install time, under a progress readout and a watchdog —
 * so a quit that is cut short (a logout, a force-quit) cannot catch it half way
 * through a bundle's worth of writes.
 *
 * The first rename is the commit point, and the old bundle is moved aside
 * rather than deleted, so a failure of the second puts it back. Removing the
 * old bundle LAST, and only on success, is the step with nothing left to
 * protect.
 */
export async function applyStagedUpdate(bundlePath: string): Promise<void> {
  const staged = stagedBundlePath(bundlePath);
  await access(staged, constants.F_OK);
  const backup = `${bundlePath}${BACKUP_SUFFIX}${process.pid}`;
  // BEFORE the commit point, so a failure here is a genuine refusal to start —
  // renaming onto a leftover would be the destructive kind of surprise. Under
  // {@link withoutAsar}, like every removal here: a leftover backup is a bundle.
  await removeTree(backup);
  await rename(bundlePath, backup);
  try {
    await rename(staged, bundlePath);
  } catch (err) {
    await rename(backup, bundlePath);
    throw err;
  }
  // AFTER the commit point: the new bundle is already in place, so failing to
  // remove the old one cannot be allowed to report the update as failed.
  await discard(backup);
}
