import { createHash } from 'node:crypto';
import { readdirSync } from 'node:fs';
import type * as nodeFsPromisesModule from 'node:fs/promises';
import {
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  stat,
  writeFile,
} from 'node:fs/promises';
import { createServer, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * `ditto` is the one thing stubbed wholesale. Everything else is the real
 * filesystem in a temp directory: the rename/restore dance is the whole point
 * of the installer, and a mocked `fs` would pin the calls it makes rather than
 * whether the user's app survives a failed copy.
 *
 * ONE narrow exception, and it is a fault injector rather than a stub: `rm`
 * refuses exactly the paths a test puts in {@link unremovable} and is the real
 * `rm` for every other path. Two tests here need a removal to FAIL, and the
 * obvious way to arrange that — making the directory unwritable with `chmod` —
 * is not a failure at all when the suite runs as root, because permission bits
 * do not restrict uid 0: the removal succeeds, the error path is never entered,
 * and both tests fail while the code they cover is correct. No portable
 * filesystem trick fixes that (an immutable flag, a mount point and a read-only
 * filesystem each work on one platform or need privileges), so the fault is
 * injected instead. What is asserted stays real throughout — that the update
 * still completed, and that the undeleted directory is genuinely still on disk.
 *
 * `rename` carries the same kind of injector ({@link unrenamable}) for the one
 * failure the swap at quit has to survive: the second rename of its pair,
 * landing after the running bundle has already been moved aside.
 */
type DittoOptions = { signal?: AbortSignal };
type DittoCallback = (err: Error | null, result?: unknown) => void;

/**
 * Paths whose removal — or, for the second set, whose rename — must fail for
 * the test currently running. Registered by the test, cleared between them,
 * and consulted by the injectors below.
 */
const { unremovable, unrenamable, unaccessible } = vi.hoisted(() => ({
  unremovable: new Set<string>(),
  unrenamable: new Set<string>(),
  unaccessible: new Map<string, string>(),
}));

vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof nodeFsPromisesModule>();
  return {
    ...actual,
    rm: (
      path: Parameters<typeof actual.rm>[0],
      options?: Parameters<typeof actual.rm>[1],
    ) =>
      typeof path === 'string' && unremovable.has(path)
        ? Promise.reject(
            Object.assign(
              new Error(`EPERM: operation not permitted, rm '${path}'`),
              {
                code: 'EPERM',
              },
            ),
          )
        : actual.rm(path, options),
    rename: (
      from: Parameters<typeof actual.rename>[0],
      to: Parameters<typeof actual.rename>[1],
    ) =>
      typeof from === 'string' && unrenamable.has(from)
        ? Promise.reject(
            Object.assign(
              new Error(
                `EXDEV: cross-device link not permitted, rename '${from}'`,
              ),
              { code: 'EXDEV' },
            ),
          )
        : actual.rename(from, to),
    access: (
      path: Parameters<typeof actual.access>[0],
      mode?: Parameters<typeof actual.access>[1],
    ) => {
      const code =
        typeof path === 'string' ? unaccessible.get(path) : undefined;
      return code === undefined
        ? actual.access(path, mode)
        : Promise.reject(
            Object.assign(
              new Error(
                `${code}: operation not permitted, access '${String(path)}'`,
              ),
              { code },
            ),
          );
    },
  };
});

const mocks = vi.hoisted(() => ({
  ditto:
    vi.fn<
      (
        file: string,
        args: string[],
        options: { signal?: AbortSignal },
      ) => Promise<void>
    >(),
}));

vi.mock('node:child_process', () => ({
  // `promisify` appends the callback to whatever it was handed, so the swap's
  // signalled calls put it FOURTH and the quarantine strip still puts it third.
  // Reading it by position is what keeps both shapes working.
  execFile: (
    file: string,
    args: string[],
    optionsOrCb: DittoOptions | DittoCallback,
    maybeCb?: DittoCallback,
  ): void => {
    const cb = typeof optionsOrCb === 'function' ? optionsOrCb : maybeCb!;
    const options = typeof optionsOrCb === 'function' ? {} : optionsOrCb;
    void mocks
      .ditto(file, args, options)
      .then(() => cb(null, { stdout: '', stderr: '' }))
      .catch((err: unknown) => {
        cb(err instanceof Error ? err : new Error(String(err)));
      });
  },
}));

import {
  classifyUpdateError,
  UpdateFailureError,
} from '../shared/update-failure';
import { DownloadStalledError } from './download';
import {
  applyStagedUpdate,
  bundleWriteProblem,
  canWriteBundle,
  resolveBundlePath,
  stagedBundlePath,
  stageUpdate,
  sweepUpdateDebris,
} from './update-installer';
import type { LatestRelease } from './updater';

const ZIP_BYTES = Buffer.from('the new Geniro release archive');
const ZIP_NAME = 'Geniro-1.4.0-arm64-mac.zip';
const ZIP_URL = `https://example.test/${ZIP_NAME}`;
const SUMS_URL = 'https://example.test/SHA256SUMS.txt';

function digestOf(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex');
}

function release(overrides: Partial<LatestRelease> = {}): LatestRelease {
  return {
    version: '1.4.0',
    zip: { name: ZIP_NAME, url: ZIP_URL, size: ZIP_BYTES.length },
    checksums: { name: 'SHA256SUMS.txt', url: SUMS_URL, size: null },
    ...overrides,
  };
}

/** Serve the checksum text and the archive bytes as real `Response`s. */
function serve(sumsText: string, zip: Buffer = ZIP_BYTES): void {
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string) =>
      Promise.resolve(
        url === SUMS_URL
          ? new Response(sumsText)
          : // Sliced to a plain ArrayBuffer: a Node Buffer is a valid body at
            // runtime but not in the DOM `BodyInit` union the types describe.
            new Response(
              zip.buffer.slice(
                zip.byteOffset,
                zip.byteOffset + zip.byteLength,
              ) as ArrayBuffer,
              { headers: { 'content-length': String(zip.length) } },
            ),
      ),
    ),
  );
}

let root: string;
let bundlePath: string;
let workDir: string;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'geniro-update-spec-'));
  bundlePath = join(root, 'Applications', 'Geniro.app');
  workDir = join(root, 'work');
  await mkdir(bundlePath, { recursive: true });
  await writeFile(join(bundlePath, 'marker'), 'installed-1.3.0');

  // A `ditto` that really moves bytes, so the swap can be observed: `-x -k`
  // unpacks an archive into a bundle, the two-argument form copies one.
  mocks.ditto.mockImplementation(async (file, args) => {
    if (args[0] === '-x') {
      const unpacked = args[3]!;
      const staged = join(unpacked, basename(bundlePath));
      await mkdir(staged, { recursive: true });
      await writeFile(join(staged, 'marker'), 'installed-1.4.0');
      return;
    }
    if (file.endsWith('xattr')) {
      return;
    }
    const [from, to] = args as [string, string];
    await mkdir(to, { recursive: true });
    await writeFile(join(to, 'marker'), await readFile(join(from, 'marker')));
  });
  serve(`${digestOf(ZIP_BYTES)}  ${ZIP_NAME}\n`);
});

afterEach(async () => {
  vi.unstubAllGlobals();
  mocks.ditto.mockReset();
  // Before the cleanup below, or a path one test made unremovable would still
  // be refused while the next test's temp tree is being torn down.
  unremovable.clear();
  unrenamable.clear();
  unaccessible.clear();
  await rm(root, { recursive: true, force: true });
});

/** What the bundle at `bundlePath` currently claims to be. */
async function installedVersion(): Promise<string> {
  return readFile(join(bundlePath, 'marker'), 'utf8');
}

describe('resolveBundlePath', () => {
  it('walks up from the executable to the .app', () => {
    expect(
      resolveBundlePath('/Applications/Geniro.app/Contents/MacOS/Geniro'),
    ).toBe('/Applications/Geniro.app');
  });

  it('refuses a translocated copy, which sits on a read-only synthetic mount', () => {
    // Writing there would appear to succeed and change nothing on disk — an
    // update that keeps coming back after every "successful" install.
    expect(
      resolveBundlePath(
        '/private/var/folders/x/AppTranslocation/ABC/d/Geniro.app/Contents/MacOS/Geniro',
      ),
    ).toBeNull();
  });

  it('returns null when the executable is not inside a bundle at all', () => {
    expect(resolveBundlePath('/usr/local/bin/geniro')).toBeNull();
  });
});

describe('canWriteBundle', () => {
  it('answers false for a bundle that is not there', async () => {
    expect(await canWriteBundle(join(root, 'Nope.app'))).toBe(false);
  });

  it('answers true for one this process owns', async () => {
    expect(await canWriteBundle(bundlePath)).toBe(true);
  });
});

describe('stageUpdate', () => {
  it('stages the release BESIDE the app and leaves the running bundle alone', async () => {
    // The whole of the fix. Replacing `app.asar` under a running app left the
    // renderer reading the new archive at the old one's offsets, so the next
    // screen it loaded threw "Unexpected token ')'" — nothing may reach the
    // running bundle before the app quits.
    const stages: string[] = [];

    await stageUpdate({
      release: release(),
      bundlePath,
      workDir,
      onStage: (stage) => stages.push(stage),
    });

    expect(await installedVersion()).toBe('installed-1.3.0');
    expect(
      await readFile(join(stagedBundlePath(bundlePath), 'marker'), 'utf8'),
    ).toBe('installed-1.4.0');
    // Beside the app, so the swap at quit is a same-volume rename.
    expect((await readdir(join(root, 'Applications'))).sort()).toEqual(
      ['Geniro.app', basename(stagedBundlePath(bundlePath))].sort(),
    );
    // And no scratch directory left in userData.
    expect(await readdir(workDir)).toEqual([]);
    expect(stages).toEqual([
      'downloading',
      'verifying',
      'unpacking',
      'staging',
    ]);
  });

  it('does NOT fail the update when the scratch cleanup cannot finish', async () => {
    // REPORTED verbatim: "The update could not be installed. ENOTEMPTY:
    // directory not empty, rmdir '…/updates/update-1eJcO3/unpacked/Geniro.app/
    // Contents/Resources'". That rmdir runs in the `finally`, AFTER the release
    // is already staged — so a tidy-up losing a race with Spotlight reported a
    // finished update as a failed one. The scratch is made unremovable here,
    // which is the same shape of failure.
    await stageUpdate({
      release: release(),
      bundlePath,
      workDir,
      onStage: (stage) => {
        if (stage === 'unpacking') {
          // The scratch is named by `mkdtemp`, so it can only be identified
          // once it exists. Registering it HERE is what makes its later
          // removal fail — the one in the `finally` — while the unpack that is
          // still using it goes through untouched.
          for (const name of readdirSync(workDir)) {
            if (name.startsWith('update-')) {
              unremovable.add(join(workDir, name));
            }
          }
        }
      },
    });

    // The release is staged, and nothing threw.
    expect(
      await readFile(join(stagedBundlePath(bundlePath), 'marker'), 'utf8'),
    ).toBe('installed-1.4.0');
    // …and the cleanup really did fail, so this is not passing by accident.
    expect(
      (await readdir(workDir)).some((name) => name.startsWith('update-')),
    ).toBe(true);
  });

  it('sweeps a scratch directory an earlier run could not remove', async () => {
    // The other half of swallowing that failure: without this, a directory
    // macOS held open for a second would sit in Application Support with a
    // release archive in it for good.
    const stale = join(workDir, 'update-leftover');
    await mkdir(stale, { recursive: true });
    await writeFile(join(stale, 'Geniro.zip'), 'a previous download');

    await stageUpdate({ release: release(), bundlePath, workDir });

    expect(await readdir(workDir)).toEqual([]);
  });

  it('reports download progress against the declared length', async () => {
    const fractions: (number | null)[] = [];

    await stageUpdate({
      release: release(),
      bundlePath,
      workDir,
      onProgress: ({ fraction }) => fractions.push(fraction),
    });

    expect(fractions.length).toBeGreaterThan(0);
    expect(fractions.at(-1)).toBe(1);
  });

  it('refuses a release with no published checksum, without touching the app', async () => {
    await expect(
      stageUpdate({
        release: release({ checksums: null }),
        bundlePath,
        workDir,
      }),
    ).rejects.toThrow(/SHA256SUMS/);

    // The whole reason the refusal exists: the build is not notarized, so
    // nothing on the system vets a download and an unverifiable one must never
    // reach the bundle.
    expect(await installedVersion()).toBe('installed-1.3.0');
    expect(mocks.ditto).not.toHaveBeenCalled();
  });

  it('refuses a download whose digest does not match the published one', async () => {
    serve(`${digestOf(Buffer.from('some other build'))}  ${ZIP_NAME}\n`);

    await expect(
      stageUpdate({ release: release(), bundlePath, workDir }),
    ).rejects.toThrow(/checksum mismatch/);

    expect(await installedVersion()).toBe('installed-1.3.0');
    // Nothing was unpacked either — the refusal is before the archive is
    // opened, not after.
    expect(mocks.ditto).not.toHaveBeenCalled();
  });

  it('refuses when the checksum file carries no entry for this archive', async () => {
    serve(`${digestOf(ZIP_BYTES)}  some-other-asset.zip\n`);

    await expect(
      stageUpdate({ release: release(), bundlePath, workDir }),
    ).rejects.toThrow(/no entry for/);

    expect(await installedVersion()).toBe('installed-1.3.0');
  });

  it('stops before the copy when the caller has abandoned it', async () => {
    // The service's watchdog abandons a wedged install, and the user can retry
    // the moment it does — so abandoning has to CANCEL rather than merely stop
    // listening, or the retry is a second `ditto` writing the same staged
    // bundle underneath the first.
    const aborter = new AbortController();

    await expect(
      stageUpdate({
        release: release(),
        bundlePath,
        workDir,
        signal: aborter.signal,
        onStage: (stage) => {
          if (stage === 'staging') {
            aborter.abort(new Error('the update made no progress'));
          }
        },
      }),
    ).rejects.toThrow(/no progress/);

    // Nothing was staged beside the app, and the app itself is untouched.
    expect(await readdir(join(root, 'Applications'))).toEqual(['Geniro.app']);
    expect(await installedVersion()).toBe('installed-1.3.0');
    // The scratch is gone — the `finally` runs on this path too — and only the
    // verified archive stays, for the retry.
    expect(await readdir(workDir)).toEqual(['partial-1.4.0']);
    // The signal reaches `ditto` itself, so a copy already running is killed
    // rather than left to finish into a bundle nobody is waiting for.
    expect(mocks.ditto.mock.calls[0]?.[2]?.signal).toBe(aborter.signal);
  });

  it('leaves nothing half-copied beside the app when the copy fails', async () => {
    const unpack = mocks.ditto.getMockImplementation()!;
    mocks.ditto.mockImplementation(async (file, args, options) => {
      if (args[0] === '-x') {
        return unpack(file, args, options);
      }
      if (file.endsWith('xattr')) {
        return;
      }
      // A copy that gets part of the way: the directory exists, the bytes do
      // not.
      await mkdir(args[1]!, { recursive: true });
      throw new Error('ditto: No space left on device');
    });

    await expect(
      stageUpdate({ release: release(), bundlePath, workDir }),
    ).rejects.toThrow(/No space left/);

    // A half-written bundle beside the app is a bundle's worth of disk that
    // nothing will ever apply — removed here rather than left for the next
    // launch's sweep.
    expect(await readdir(join(root, 'Applications'))).toEqual(['Geniro.app']);
    expect(await installedVersion()).toBe('installed-1.3.0');
  });
});

describe('applyStagedUpdate', () => {
  it('puts the staged release in place and removes the old bundle', async () => {
    await stageUpdate({ release: release(), bundlePath, workDir });

    await applyStagedUpdate(bundlePath);

    expect(await installedVersion()).toBe('installed-1.4.0');
    // No `.old-<pid>` bundle left beside it — a 400MB copy of the previous
    // version in /Applications is not an acceptable souvenir — and nothing
    // staged either: the staging IS what moved into place.
    expect(await readdir(join(root, 'Applications'))).toEqual(['Geniro.app']);
  });

  it('refuses when nothing is staged, and leaves the app where it is', async () => {
    await expect(applyStagedUpdate(bundlePath)).rejects.toThrow(/ENOENT/);

    expect(await installedVersion()).toBe('installed-1.3.0');
    expect(await readdir(join(root, 'Applications'))).toEqual(['Geniro.app']);
  });

  it('puts the original bundle back when the staged one cannot be moved into place', async () => {
    await stageUpdate({ release: release(), bundlePath, workDir });
    unrenamable.add(stagedBundlePath(bundlePath));

    await expect(applyStagedUpdate(bundlePath)).rejects.toThrow(/EXDEV/);

    // The failure lands AFTER the old bundle has been renamed aside, which is
    // the only window in which a user can lose their installed app. Without
    // the restore they would be left with no Geniro at all.
    expect(await installedVersion()).toBe('installed-1.3.0');
    expect((await readdir(join(root, 'Applications'))).sort()).toEqual(
      ['Geniro.app', basename(stagedBundlePath(bundlePath))].sort(),
    );
  });
});

describe('sweepUpdateDebris', () => {
  it('removes leftover scratch AND leftover bundle backups, and names what it removed', async () => {
    // REPORTED: ~224MB of exactly this, from updates that had SUCCEEDED days
    // earlier — two scratch trees and two `.old-*` backups, each eroded down to
    // the `Contents/Resources` the cleanup had not finished emptying. Both
    // removals are best-effort inside the install (a cleanup that throws
    // reported a completed update as a failed one), so the guarantee has to
    // live at launch, where nothing is running.
    await mkdir(join(workDir, 'update-aaa', 'unpacked'), { recursive: true });
    await writeFile(join(workDir, 'update-aaa', ZIP_NAME), 'a dead download');
    await mkdir(`${bundlePath}.old-111`, { recursive: true });
    await mkdir(`${bundlePath}.old-222`, { recursive: true });
    // Not ours, and never touched: the match is on the names this file writes.
    await mkdir(join(workDir, 'something-else'), { recursive: true });

    const removed = await sweepUpdateDebris({
      workDir,
      bundlePath,
      currentVersion: '1.3.0',
    });

    expect(removed.sort()).toEqual(
      [
        join(workDir, 'update-aaa'),
        `${bundlePath}.old-111`,
        `${bundlePath}.old-222`,
      ].sort(),
    );
    expect(await readdir(workDir)).toEqual(['something-else']);
    // The app ITSELF survives, which is the whole risk in matching by prefix:
    // `Geniro.app` does not start with `Geniro.app.old-`.
    expect(await readdir(join(root, 'Applications'))).toEqual(['Geniro.app']);
    expect(await installedVersion()).toBe('installed-1.3.0');
  });

  it('removes partial downloads of this version or an older one, keeps a newer one, and names what it removed', async () => {
    for (const version of ['1.3.0', '1.4.0', '1.5.0']) {
      await mkdir(join(workDir, `partial-${version}`), { recursive: true });
      await writeFile(
        join(workDir, `partial-${version}`, ZIP_NAME),
        'a download',
      );
    }

    const removed = await sweepUpdateDebris({
      workDir,
      bundlePath,
      currentVersion: '1.4.0',
    });

    expect(removed.sort()).toEqual(
      [join(workDir, 'partial-1.3.0'), join(workDir, 'partial-1.4.0')].sort(),
    );
    expect(await readdir(workDir)).toEqual(['partial-1.5.0']);
  });

  it("removes a release an earlier launch staged and never applied — never this launch's own", async () => {
    // A launch that crashed or was force-quit never reaches the quit that
    // applies its staging, and nothing else would ever remove it. This
    // process's own staging is a release still waiting for its quit.
    await mkdir(`${bundlePath}.new-111`, { recursive: true });
    await mkdir(stagedBundlePath(bundlePath), { recursive: true });

    const removed = await sweepUpdateDebris({
      workDir,
      bundlePath,
      currentVersion: '1.3.0',
    });

    expect(removed).toEqual([`${bundlePath}.new-111`]);
    expect((await readdir(join(root, 'Applications'))).sort()).toEqual(
      ['Geniro.app', basename(stagedBundlePath(bundlePath))].sort(),
    );
  });

  it('deletes with asar support switched OFF, and switches it back on at the end', async () => {
    // The reported hang, and the ONLY part of it a node-environment spec can
    // observe. Under electron `fs.rm({recursive})` walks INTO an `app.asar` —
    // it stats as a directory there — and never comes back; measured at 30s+
    // and still running on a 111KB archive, against 1ms under node. So this
    // suite cannot reproduce the hang, and pinning "the tree is gone" would
    // certify nothing: that passes with the fix deleted. The flag is what
    // behaves identically in both runtimes, so the flag is what is pinned.
    //
    // Sampled every event-loop turn rather than checked once, because the raise
    // has to cover the WALK and not merely bracket the call. It is deliberately
    // NOT asserted over the whole sweep: the flag is legitimately down while
    // the sweep is still READING directories, and an `every` over those samples
    // is a test that passes or fails on scheduling.
    //
    // The refcount in `withoutAsar` is entered here — two trees are deleted
    // concurrently — but not claimed. A refcounted restore and a naive one
    // produce the same edge sequence seen from outside, so no assertion over
    // real filesystem work distinguishes them, and a title saying otherwise
    // would certify nothing.
    const slow = join(workDir, 'update-slow');
    await mkdir(slow, { recursive: true });
    await Promise.all(
      Array.from({ length: 150 }, (_, i) =>
        writeFile(join(slow, `file-${i}`), 'a dead download'),
      ),
    );
    await mkdir(`${bundlePath}.old-111`, { recursive: true });

    const samples: unknown[] = [];
    let sampling = true;
    const sampler = (async (): Promise<void> => {
      while (sampling) {
        samples.push(process.noAsar);
        await new Promise((resolve) => {
          setImmediate(resolve);
        });
      }
    })();
    const removed = await sweepUpdateDebris({
      workDir,
      bundlePath,
      currentVersion: '1.3.0',
    });
    sampling = false;
    await sampler;

    // Deleting 150 files spans many loop turns, so a sample taken while one was
    // in flight is guaranteed — and with the raise removed there is no `true`
    // among them at all, which is exactly what makes this a pin rather than a
    // description.
    expect(samples).toContain(true);
    // And lowered again: left raised, every later `require` of a path inside
    // the app's own archive would fail for the rest of the launch.
    expect(process.noAsar).toBe(false);
    expect(removed.sort()).toEqual([`${bundlePath}.old-111`, slow].sort());
  });

  it('names only what it actually removed, not what it tried to remove', async () => {
    // The log line built from this list is the sweep's only record. A path it
    // names while the directory is still sitting there sends whoever reads it
    // looking somewhere else — which is how 118MB of undeletable archive went
    // on being reported as removed, launch after launch.
    const locked = join(workDir, 'update-locked');
    await mkdir(locked, { recursive: true });
    await writeFile(join(locked, 'trapped'), 'cannot be unlinked');
    await mkdir(join(workDir, 'update-ok'), { recursive: true });
    // This one's removal fails and the other's does not, so the sweep has to
    // tell them apart rather than reporting whatever it walked.
    unremovable.add(locked);

    const removed = await sweepUpdateDebris({
      workDir,
      bundlePath,
      currentVersion: '1.3.0',
    });

    expect(removed).toEqual([join(workDir, 'update-ok')]);
    // The real observable, not the injector's own say-so: the directory the
    // sweep left out of its list is still sitting on disk.
    expect(await readdir(workDir)).toEqual(['update-locked']);
  });

  it('answers a clean install with nothing, rather than failing on a work dir that was never created', async () => {
    expect(
      await sweepUpdateDebris({
        workDir: join(root, 'never-downloaded-anything'),
        bundlePath,
        currentVersion: '1.3.0',
      }),
    ).toEqual([]);
  });
});

describe('bundleWriteProblem', () => {
  it('finds nothing in the way of a bundle this process can write', async () => {
    expect(await bundleWriteProblem(bundlePath)).toBeNull();
  });

  it('names the folder the bundle sits in when macOS refuses this user write to it', async () => {
    unaccessible.set(join(root, 'Applications'), 'EACCES');

    const problem = await bundleWriteProblem(bundlePath);

    expect(problem).toBeInstanceOf(UpdateFailureError);
    expect(classifyUpdateError(problem, 'download')).toMatchObject({
      reason: 'no-permission',
      code: 'EACCES',
      path: join(root, 'Applications'),
    });
  });

  it('calls a read-only volume a place to move the app out of', async () => {
    unaccessible.set(join(root, 'Applications'), 'EROFS');

    expect(
      classifyUpdateError(await bundleWriteProblem(bundlePath), 'download')
        .reason,
    ).toBe('not-installable-location');
  });
});

const PART_BYTES = 1024;
const PARTS = 12;
const PAYLOAD = Buffer.concat(
  Array.from({ length: PARTS }, (_, i) =>
    Buffer.alloc(PART_BYTES, `part-${i}|`),
  ),
);
const realFetch = globalThis.fetch;

interface ArchiveServer {
  url: string;
  ranges: (string | undefined)[];
  close: () => Promise<void>;
}

function part(index: number): Buffer {
  return PAYLOAD.subarray(index * PART_BYTES, (index + 1) * PART_BYTES);
}

function pause(ms: number, res?: ServerResponse): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    res?.once('close', () => {
      clearTimeout(timer);
      resolve();
    });
  });
}

async function serveArchive(
  respond: (res: ServerResponse, range: string | undefined) => Promise<void>,
): Promise<ArchiveServer> {
  const ranges: (string | undefined)[] = [];
  const server: Server = createServer((req, res) => {
    ranges.push(req.headers.range);
    respond(res, req.headers.range).catch(() => res.destroy());
  });
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', resolve);
  });
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}/${ZIP_NAME}`,
    ranges,
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
}

function stubChecksums(sumsText: string): void {
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string, init?: RequestInit) =>
      url === SUMS_URL
        ? Promise.resolve(new Response(sumsText))
        : realFetch(url, init),
    ),
  );
}

function archiveRelease(
  url: string,
  size: number | null = PAYLOAD.length,
): LatestRelease {
  return release({ zip: { name: ZIP_NAME, url, size } });
}

async function failureOf(run: Promise<unknown>): Promise<unknown> {
  return run.then(
    () => {
      throw new Error('the install was expected to fail');
    },
    (err: unknown) => err,
  );
}

async function cutOff(res: ServerResponse, bytes: number): Promise<void> {
  res.writeHead(200, { 'content-length': String(PAYLOAD.length) });
  res.write(PAYLOAD.subarray(0, bytes));
  await pause(200);
  res.destroy();
}

function resumeFrom(res: ServerResponse, range: string | undefined): void {
  const from = Number(/^bytes=(\d+)-$/.exec(range ?? '')?.[1]);
  res.writeHead(206, {
    'content-length': String(PAYLOAD.length - from),
    'content-range': `bytes ${from}-${PAYLOAD.length - 1}/${PAYLOAD.length}`,
  });
  res.end(PAYLOAD.subarray(from));
}

describe('stageUpdate over the network', () => {
  it('keeps going while bytes keep arriving, however long the whole download takes', async () => {
    const stallTimeoutMs = 500;
    const server = await serveArchive(async (res) => {
      res.writeHead(200, { 'content-length': String(PAYLOAD.length) });
      for (let i = 0; i < PARTS; i++) {
        res.write(part(i));
        if (i < PARTS - 1) {
          await pause(150);
        }
      }
      res.end();
    });
    stubChecksums(`${digestOf(PAYLOAD)}  ${ZIP_NAME}\n`);
    const started = Date.now();

    try {
      await stageUpdate({
        release: archiveRelease(server.url),
        bundlePath,
        workDir,
        stallTimeoutMs,
      });
    } finally {
      await server.close();
    }

    expect(Date.now() - started).toBeGreaterThan(3 * stallTimeoutMs);
    expect(await installedVersion()).toBe('installed-1.3.0');
    expect(
      await readFile(join(stagedBundlePath(bundlePath), 'marker'), 'utf8'),
    ).toBe('installed-1.4.0');
  });

  it('gives up on a download that goes quiet for longer than its stall budget', async () => {
    const server = await serveArchive(async (res) => {
      res.writeHead(200, { 'content-length': String(PAYLOAD.length) });
      res.write(part(0));
      await pause(5000, res);
    });
    stubChecksums(`${digestOf(PAYLOAD)}  ${ZIP_NAME}\n`);

    const error = await failureOf(
      stageUpdate({
        release: archiveRelease(server.url),
        bundlePath,
        workDir,
        stallTimeoutMs: 300,
      }),
    );
    await server.close();

    expect(error).toBeInstanceOf(DownloadStalledError);
    expect(classifyUpdateError(error, 'download').reason).toBe('timeout');
    expect(await installedVersion()).toBe('installed-1.3.0');
  });

  it('resumes a cut-off download from the bytes on disk, and verifies the whole archive', async () => {
    const server = await serveArchive(async (res, range) => {
      if (range === undefined) {
        await cutOff(res, 5 * PART_BYTES);
      } else {
        resumeFrom(res, range);
      }
    });
    stubChecksums(`${digestOf(PAYLOAD)}  ${ZIP_NAME}\n`);
    const release = archiveRelease(server.url);

    await failureOf(stageUpdate({ release, bundlePath, workDir }));
    const cutAt = (await stat(join(workDir, 'partial-1.4.0', ZIP_NAME))).size;
    await stageUpdate({ release, bundlePath, workDir });
    await server.close();

    expect(cutAt).toBeGreaterThan(0);
    expect(cutAt).toBeLessThan(PAYLOAD.length);
    expect(server.ranges).toEqual([undefined, `bytes=${cutAt}-`]);
    expect(
      await readFile(join(stagedBundlePath(bundlePath), 'marker'), 'utf8'),
    ).toBe('installed-1.4.0');
  });

  it("keeps the partial download of this version and removes every other version's", async () => {
    await mkdir(join(workDir, 'partial-1.3.0'), { recursive: true });
    await writeFile(
      join(workDir, 'partial-1.3.0', ZIP_NAME),
      'an older download',
    );
    const server = await serveArchive((res) => cutOff(res, 5 * PART_BYTES));
    stubChecksums(`${digestOf(PAYLOAD)}  ${ZIP_NAME}\n`);

    await failureOf(
      stageUpdate({ release: archiveRelease(server.url), bundlePath, workDir }),
    );
    await server.close();

    expect(await readdir(workDir)).toEqual(['partial-1.4.0']);
  });

  it('throws checksum-mismatch, and clears the partial download it refuses', async () => {
    serve(`${digestOf(Buffer.from('some other build'))}  ${ZIP_NAME}\n`);

    const error = await failureOf(
      stageUpdate({ release: release(), bundlePath, workDir }),
    );

    expect(error).toBeInstanceOf(UpdateFailureError);
    expect(classifyUpdateError(error, 'verify').reason).toBe(
      'checksum-mismatch',
    );
    expect(await readdir(workDir)).toEqual([]);
  });

  it('refuses a release that publishes no checksum file as missing-checksums', async () => {
    const error = await failureOf(
      stageUpdate({
        release: release({ checksums: null }),
        bundlePath,
        workDir,
      }),
    );

    expect(error).toBeInstanceOf(UpdateFailureError);
    expect(classifyUpdateError(error, 'download').reason).toBe(
      'missing-checksums',
    );
  });

  it('refuses before the first byte when the volume cannot hold the update', async () => {
    const server = await serveArchive(async (res) => {
      res.end(PAYLOAD);
    });
    stubChecksums(`${digestOf(PAYLOAD)}  ${ZIP_NAME}\n`);

    const error = await failureOf(
      stageUpdate({
        release: archiveRelease(server.url),
        bundlePath,
        workDir,
        freeBytes: () => Promise.resolve(1000),
      }),
    );
    await server.close();

    expect(classifyUpdateError(error, 'download')).toMatchObject({
      reason: 'disk-full',
      code: 'ENOSPC',
      freeBytes: 1000,
    });
    expect(classifyUpdateError(error, 'download').neededBytes).toBeGreaterThan(
      PAYLOAD.length,
    );
    expect(server.ranges).toEqual([]);
  });

  it('skips the space check when the feed did not say how big the archive is', async () => {
    const freeBytes = vi.fn(() => Promise.resolve(0));

    await stageUpdate({
      release: release({
        zip: { name: ZIP_NAME, url: ZIP_URL, size: null },
      }),
      bundlePath,
      workDir,
      freeBytes,
    });

    expect(freeBytes).not.toHaveBeenCalled();
    expect(
      await readFile(join(stagedBundlePath(bundlePath), 'marker'), 'utf8'),
    ).toBe('installed-1.4.0');
  });
});
