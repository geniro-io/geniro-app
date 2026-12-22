import { describe, expect, it } from 'vitest';

import type { UpdateFailure, UpdateStep } from './contracts';
import {
  classifyUpdateError,
  isUpdateFailure,
  UpdateFailureError,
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

  it('reads a connect timeout off its cause', () => {
    expect(
      classify(
        networkError('UND_ERR_CONNECT_TIMEOUT', 'Connect Timeout Error'),
      ),
    ).toMatchObject({ reason: 'timeout', code: 'UND_ERR_CONNECT_TIMEOUT' });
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
