import { describe, expect, it } from 'vitest';

import type {
  UpdateEnvironment,
  UpdateFailure,
  UpdateFailureReason,
  UpdateStep,
} from './contracts';
import {
  classifyUpdateError,
  manualDownloadUrl,
  updateFailureAdvice,
  updateFailureDetails,
  UpdateFailureError,
  updateFailureHeadline,
} from './update-failure';

const GB = 1024 ** 3;

const REASONS: UpdateFailureReason[] = [
  'offline',
  'timeout',
  'proxy-or-certificate',
  'http',
  'disk-full',
  'no-permission',
  'not-installable-location',
  'checksum-mismatch',
  'corrupt-archive',
  'missing-checksums',
  'daemon-not-stopped',
  'migration-failed',
  'already-running',
  'unknown',
];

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

  it.each(['ENOTFOUND', 'ECONNRESET'])('counts %s as offline', (code) => {
    expect(classify(networkError(code, code)).reason).toBe('offline');
  });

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
  it.each(REASONS)('gives a %s failure a sentence to act on', (reason) => {
    expect(
      updateFailureAdvice(
        failure({ reason, neededBytes: 4 * GB, freeBytes: 1 * GB }),
      ),
    ).toMatch(/\S/);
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
