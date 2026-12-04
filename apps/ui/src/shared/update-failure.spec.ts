import { describe, expect, it } from 'vitest';

import type { UpdateEnvironment, UpdateFailure, UpdateStep } from './contracts';
import {
  classifyUpdateError,
  isUpdateFailure,
  manualDownloadUrl,
  updateFailureAdvice,
  updateFailureDetails,
  UpdateFailureError,
  updateFailureHeadline,
} from './update-failure';

const GB = 1024 ** 3;

function failure(patch: Partial<UpdateFailure> = {}): UpdateFailure {
  return {
    step: 'download',
    reason: 'offline',
    error: 'fetch failed',
    code: null,
    path: null,
    at: '2026-12-04T10:15:00.000Z',
    fromVersion: '1.4.0',
    toVersion: '1.5.0',
    neededBytes: null,
    freeBytes: null,
    ...patch,
  };
}

function networkError(code: string, message: string): TypeError {
  return new TypeError('fetch failed', { cause: { code, message } });
}

function systemError(
  message: string,
  code: string,
  extra: Record<string, unknown> = {},
): Error {
  return Object.assign(new Error(message), { code, ...extra });
}

function classify(err: unknown, step: UpdateStep = 'download') {
  return classifyUpdateError(err, step);
}

describe('classifyUpdateError', () => {
  it('reads an offline failure off its cause, with the cause unfolded into the error', () => {
    expect(
      classify(networkError('ENOTFOUND', 'getaddrinfo ENOTFOUND github.com')),
    ).toEqual({
      reason: 'offline',
      error: 'fetch failed: getaddrinfo ENOTFOUND github.com',
      code: 'ENOTFOUND',
      path: null,
      neededBytes: null,
      freeBytes: null,
    });
  });

  it.each(['ENOTFOUND', 'ECONNRESET', 'ECONNREFUSED'])(
    'counts %s as offline',
    (code) => {
      expect(classify(networkError(code, code)).reason).toBe('offline');
    },
  );

  it('reads a connect timeout off its cause', () => {
    expect(
      classify(
        networkError('UND_ERR_CONNECT_TIMEOUT', 'Connect Timeout Error'),
      ),
    ).toMatchObject({ reason: 'timeout', code: 'UND_ERR_CONNECT_TIMEOUT' });
  });

  it('counts an error named TimeoutError as a timeout', () => {
    const err = Object.assign(
      new Error('The operation was aborted due to timeout'),
      { name: 'TimeoutError' },
    );

    expect(classify(err)).toMatchObject({ reason: 'timeout', code: null });
  });

  it('counts an error named DownloadStalledError as a timeout', () => {
    const err = Object.assign(
      new Error('no data from Geniro.zip for 180000 ms'),
      { name: 'DownloadStalledError' },
    );

    expect(classify(err)).toMatchObject({ reason: 'timeout', code: null });
  });

  it('reads a certificate the system does not trust as a proxy or certificate problem', () => {
    expect(
      classify(
        networkError(
          'UNABLE_TO_GET_ISSUER_CERT_LOCALLY',
          'unable to get local issuer certificate',
        ),
      ),
    ).toMatchObject({
      reason: 'proxy-or-certificate',
      code: 'UNABLE_TO_GET_ISSUER_CERT_LOCALLY',
    });
  });

  it('reads HTTP 407 as a proxy asking for credentials', () => {
    expect(
      classify(
        Object.assign(new Error('HTTP 407 downloading Geniro.zip'), {
          status: 407,
        }),
      ),
    ).toMatchObject({ reason: 'proxy-or-certificate', code: 'HTTP 407' });
  });

  it('reads any other HTTP status as an http failure with the status as its code', () => {
    expect(
      classify(
        Object.assign(new Error('HTTP 503 downloading Geniro.zip'), {
          status: 503,
        }),
      ),
    ).toMatchObject({ reason: 'http', code: 'HTTP 503' });
  });

  it('reads a full disk as disk-full', () => {
    expect(
      classify(
        systemError('ENOSPC: no space left on device', 'ENOSPC', {
          path: '/Users/test/Library/Application Support/Geniro/updates',
        }),
      ),
    ).toMatchObject({
      reason: 'disk-full',
      code: 'ENOSPC',
      path: '/Users/test/Library/Application Support/Geniro/updates',
    });
  });

  it('carries the path of a refused write', () => {
    expect(
      classify(
        systemError(
          "EACCES: permission denied, mkdir '/Applications/Geniro.app/Contents'",
          'EACCES',
          { path: '/Applications/Geniro.app' },
        ),
      ),
    ).toMatchObject({
      reason: 'no-permission',
      code: 'EACCES',
      path: '/Applications/Geniro.app',
    });
  });

  it('reads a read-only volume as a place the app cannot update from', () => {
    expect(
      classify(
        systemError('EROFS: read-only file system', 'EROFS', {
          path: '/Volumes/Geniro/Geniro.app',
        }),
      ),
    ).toMatchObject({
      reason: 'not-installable-location',
      code: 'EROFS',
    });
  });

  it('reads an unknown error at the unpack step as a damaged archive', () => {
    expect(classify(new Error('ditto: Archive read error'), 'unpack')).toEqual({
      reason: 'corrupt-archive',
      error: 'ditto: Archive read error',
      code: null,
      path: null,
      neededBytes: null,
      freeBytes: null,
    });
  });

  it('reads an unknown error anywhere else as unknown', () => {
    expect(classify(new Error('something odd'))).toMatchObject({
      reason: 'unknown',
      error: 'something odd',
    });
  });

  it.each([
    ['EPERM', 'no-permission'],
    ['ECONNREFUSED', 'offline'],
    ['ERR_TLS_HANDSHAKE', 'proxy-or-certificate'],
    ['UND_ERR_PROXY', 'proxy-or-certificate'],
  ] as const)('reads %s as %s', (code, reason) => {
    expect(classify(systemError(`${code}: test`, code)).reason).toBe(reason);
  });

  it('reads an aggregate of connection failures off its errors, not the empty message', () => {
    const err = new TypeError('fetch failed', {
      cause: new AggregateError(
        [
          Object.assign(new Error('connect ECONNREFUSED ::1:443'), {
            code: 'ECONNREFUSED',
          }),
          Object.assign(new Error('connect ECONNREFUSED 127.0.0.1:443'), {
            code: 'ECONNREFUSED',
          }),
        ],
        '',
      ),
    });

    const classified = classify(err);

    expect(classified.reason).toBe('offline');
    expect(classified.code).toBe('ECONNREFUSED');
    expect(classified.error).toContain('ECONNREFUSED');
    expect(classified.error).not.toBe('fetch failed');
  });

  it('names an aggregate with an empty message by its code', () => {
    expect(
      classify(
        Object.assign(new AggregateError([], ''), { code: 'ECONNREFUSED' }),
      ),
    ).toMatchObject({
      reason: 'offline',
      error: 'ECONNREFUSED',
      code: 'ECONNREFUSED',
    });
  });

  it('reads a ditto failure by the words in its output, not its numeric exit code', () => {
    const output =
      'Command failed: /usr/bin/ditto -x -k Geniro.zip unpacked\nditto: Error reading archive: No space left on device';

    expect(
      classify(Object.assign(new Error(output), { code: 1 }), 'unpack'),
    ).toMatchObject({ reason: 'disk-full', code: null });
  });

  it('reads a copy macOS refused as no-permission at the stage step', () => {
    const output =
      'Command failed: /usr/bin/ditto Geniro.app\nditto: Geniro.app: Operation not permitted';

    expect(
      classify(Object.assign(new Error(output), { code: 1 }), 'stage'),
    ).toMatchObject({ reason: 'no-permission', code: null });
  });

  it('reads a copy onto a read-only volume as not-installable-location', () => {
    const output =
      'Command failed: /usr/bin/ditto Geniro.app\nditto: Geniro.app: Read-only file system';

    expect(
      classify(Object.assign(new Error(output), { code: 1 }), 'stage'),
    ).toMatchObject({ reason: 'not-installable-location', code: null });
  });

  it('still reads a ditto failure with no known words as corrupt-archive at unpack', () => {
    const output = 'Command failed: /usr/bin/ditto\nditto: Unknown';

    expect(
      classify(Object.assign(new Error(output), { code: 1 }), 'unpack'),
    ).toMatchObject({ reason: 'corrupt-archive', code: null });
  });

  it.each([
    [
      'checksum-mismatch',
      new UpdateFailureError(
        'checksum-mismatch',
        'checksum mismatch for Geniro.zip',
        { path: '/work/partial-1.5.0/Geniro.zip' },
      ),
      {
        error: 'checksum mismatch for Geniro.zip',
        path: '/work/partial-1.5.0/Geniro.zip',
      },
    ],
    [
      'missing-checksums',
      new UpdateFailureError(
        'missing-checksums',
        'release v1.5.0 publishes no SHA256SUMS.txt',
      ),
      { error: 'release v1.5.0 publishes no SHA256SUMS.txt', path: null },
    ],
    [
      'migration-failed',
      new UpdateFailureError(
        'migration-failed',
        'the database could not be upgraded',
      ),
      { error: 'the database could not be upgraded', path: null },
    ],
    [
      'daemon-not-stopped',
      new UpdateFailureError('daemon-not-stopped', 'the daemon did not stop'),
      { error: 'the daemon did not stop', path: null },
    ],
    [
      'already-running',
      new UpdateFailureError('already-running', 'an update is running'),
      { error: 'an update is running', path: null },
    ],
  ] as const)(
    'passes an UpdateFailureError of class %s through with its own detail',
    (reason, err, expected) => {
      expect(classify(err)).toEqual({
        reason,
        code: null,
        neededBytes: null,
        freeBytes: null,
        ...expected,
      });
    },
  );

  it('carries the sizes of a disk-full failure its own check raised', () => {
    const err = new UpdateFailureError(
      'disk-full',
      'the update needs 4294967296 bytes on the volume of /work, and 1610612736 are free',
      {
        code: 'ENOSPC',
        path: '/work',
        neededBytes: 4 * GB,
        freeBytes: 1.5 * GB,
      },
    );

    expect(classify(err)).toEqual({
      reason: 'disk-full',
      error:
        'the update needs 4294967296 bytes on the volume of /work, and 1610612736 are free',
      code: 'ENOSPC',
      path: '/work',
      neededBytes: 4 * GB,
      freeBytes: 1.5 * GB,
    });
  });
});

describe('updateFailureHeadline', () => {
  it('names the step and the reason in one sentence', () => {
    expect(
      updateFailureHeadline(failure({ step: 'download', reason: 'offline' })),
    ).toBe('Downloading Geniro 1.5.0 failed: Geniro could not reach GitHub.');
  });

  it('puts the HTTP code after an http reason', () => {
    expect(
      updateFailureHeadline(failure({ reason: 'http', code: 'HTTP 503' })),
    ).toBe(
      'Downloading Geniro 1.5.0 failed: GitHub answered with an error (HTTP 503).',
    );
  });

  it('names the put-in-place step as putting the release in place', () => {
    expect(
      updateFailureHeadline(
        failure({ step: 'apply', reason: 'no-permission' }),
      ),
    ).toBe(
      'Putting Geniro 1.5.0 in place failed: Geniro is not allowed to change the folder it is installed in.',
    );
  });

  it('names the check step as the check for updates', () => {
    expect(
      updateFailureHeadline(
        failure({ step: 'check', reason: 'offline', toVersion: null }),
      ),
    ).toBe('Checking for updates failed: Geniro could not reach GitHub.');
  });
});

describe('updateFailureAdvice', () => {
  it.each([
    [
      'offline',
      'Check your internet connection, proxy or VPN, then press Retry.',
    ],
    [
      'timeout',
      'Check your connection, proxy or VPN, then press Retry — the download continues where it stopped.',
    ],
    [
      'proxy-or-certificate',
      'Allow github.com and objects.githubusercontent.com in your proxy, VPN or antivirus, or download the installer manually.',
    ],
    [
      'http',
      'Wait a few minutes and press Retry. If it keeps failing, download the installer manually.',
    ],
    ['disk-full', 'Free some disk space, then press Retry.'],
    [
      'no-permission',
      'Make sure Geniro is in /Applications and your account can change it. If macOS asked to let Geniro modify apps, allow it in System Settings → Privacy & Security → App Management, then press Retry — or download the installer manually.',
    ],
    [
      'not-installable-location',
      'Quit Geniro, drag it into /Applications, open it from there and press Retry — or download the installer manually.',
    ],
    [
      'checksum-mismatch',
      'Press Retry to download it again. If it keeps failing, something on your network changes downloads: download the installer manually.',
    ],
    ['corrupt-archive', 'Press Retry to download it again.'],
    ['missing-checksums', 'Download the installer manually.'],
    [
      'daemon-not-stopped',
      'Quit Geniro with ⌘Q, wait a few seconds, open it again and press Retry.',
    ],
    [
      'migration-failed',
      'Restart Geniro to try the upgrade again. If it keeps failing, copy the details and send them to the Geniro team.',
    ],
    [
      'already-running',
      'Wait for it to finish. If another Geniro window is open, quit it first.',
    ],
    [
      'unknown',
      'Press Retry. If it keeps failing, copy the details and download the installer manually.',
    ],
  ] as const)('tells a %s failure what to do', (reason, advice) => {
    expect(
      updateFailureAdvice(
        failure({ reason, neededBytes: null, freeBytes: null }),
      ),
    ).toBe(advice);
  });

  it('states the shortfall in GB for a disk-full failure', () => {
    expect(
      updateFailureAdvice(
        failure({
          reason: 'disk-full',
          neededBytes: 4 * GB,
          freeBytes: 1.5 * GB,
        }),
      ),
    ).toBe('Free at least 2.5 GB of disk space, then press Retry.');
  });

  it('asks for free space without a figure when the sizes are unknown', () => {
    expect(updateFailureAdvice(failure({ reason: 'disk-full' }))).toBe(
      'Free some disk space, then press Retry.',
    );
  });
});

describe('manualDownloadUrl', () => {
  it('links the release page of the version', () => {
    expect(manualDownloadUrl('1.5.0')).toBe(
      'https://github.com/geniro-io/geniro-app/releases/tag/v1.5.0',
    );
  });

  it('links the latest release when no version is known', () => {
    expect(manualDownloadUrl(null)).toBe(
      'https://github.com/geniro-io/geniro-app/releases/latest',
    );
  });
});

describe('updateFailureDetails', () => {
  const environment: UpdateEnvironment = {
    os: 'macOS 15.0',
    arch: 'arm64',
    installPath: '/Applications/Geniro.app',
    logPath: '/Users/test/Library/Logs/Geniro/update.log',
  };

  it('lays out the whole block Copy details puts on the clipboard', () => {
    expect(
      updateFailureDetails(
        failure({
          reason: 'disk-full',
          error: 'ENOSPC: no space left on device',
          code: 'ENOSPC',
          path: '/Users/test/Library/Application Support/Geniro/updates',
          neededBytes: 4 * GB,
          freeBytes: 1.5 * GB,
        }),
        environment,
      ),
    ).toBe(
      [
        'Problem: Downloading Geniro 1.5.0 failed: there is not enough free disk space.',
        'Error: ENOSPC: no space left on device',
        'Code: ENOSPC',
        'Step: download',
        'Reason: disk-full',
        'Version: 1.4.0 → 1.5.0',
        'Time: 2026-12-04T10:15:00.000Z',
        'System: macOS 15.0, arm64',
        'Installed at: /Applications/Geniro.app',
        'Path: /Users/test/Library/Application Support/Geniro/updates',
        'Update log: /Users/test/Library/Logs/Geniro/update.log',
        'Disk space: needs 4 GB, 1.5 GB free',
      ].join('\n'),
    );
  });

  it('marks what is unknown, and leaves out the disk line when no sizes were recorded', () => {
    expect(
      updateFailureDetails(
        failure({
          step: 'check',
          toVersion: null,
          error: 'fetch failed',
        }),
        { ...environment, installPath: null },
      ),
    ).toBe(
      [
        'Problem: Checking for updates failed: Geniro could not reach GitHub.',
        'Error: fetch failed',
        'Code: —',
        'Step: check',
        'Reason: offline',
        'Version: 1.4.0 → unknown',
        'Time: 2026-12-04T10:15:00.000Z',
        'System: macOS 15.0, arm64',
        'Installed at: not in an app bundle',
        'Path: —',
        'Update log: /Users/test/Library/Logs/Geniro/update.log',
      ].join('\n'),
    );
  });
});

describe('isUpdateFailure', () => {
  it('accepts a whole failure, with its optional fields empty or set', () => {
    expect(isUpdateFailure(failure())).toBe(true);
    expect(
      isUpdateFailure(
        failure({
          code: 'ENOSPC',
          path: '/work',
          toVersion: null,
          neededBytes: 4 * GB,
          freeBytes: 1 * GB,
        }),
      ),
    ).toBe(true);
  });

  it.each([
    ['an unknown reason', { reason: 'bogus' }],
    ['an unknown step', { step: 'nope' }],
    ['an error that is not text', { error: 42 }],
    ['a size that is not a number', { neededBytes: 'lots' }],
    ['a version that is not text', { fromVersion: null }],
    ['a time that is not text', { at: 1 }],
  ])('rejects a value with %s', (_, patch) => {
    expect(isUpdateFailure({ ...failure(), ...patch })).toBe(false);
  });

  it('rejects a value with no error text', () => {
    expect(isUpdateFailure({ ...failure(), error: undefined })).toBe(false);
  });

  it.each([null, undefined, 'a string', 7])('rejects %s', (value) => {
    expect(isUpdateFailure(value)).toBe(false);
  });
});
