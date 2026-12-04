import type {
  UpdateEnvironment,
  UpdateFailure,
  UpdateFailureReason,
  UpdateStep,
} from './contracts';

/** A failure this app raises itself, already knowing which class it is. */
export class UpdateFailureError extends Error {
  constructor(
    readonly reason: UpdateFailureReason,
    message: string,
    readonly detail: {
      code?: string;
      path?: string;
      neededBytes?: number;
      freeBytes?: number;
    } = {},
  ) {
    super(message);
    this.name = 'UpdateFailureError';
  }
}

export interface ClassifiedFailure {
  reason: UpdateFailureReason;
  error: string;
  code: string | null;
  path: string | null;
  neededBytes: number | null;
  freeBytes: number | null;
}

const OFFLINE_CODES = new Set([
  'ENOTFOUND',
  'EAI_AGAIN',
  'EAI_NONAME',
  'ECONNREFUSED',
  'ECONNRESET',
  'ECONNABORTED',
  'ENETUNREACH',
  'ENETDOWN',
  'EHOSTUNREACH',
  'EHOSTDOWN',
  'EPIPE',
  'UND_ERR_SOCKET',
  'UND_ERR_CLOSED',
]);

const TIMEOUT_CODES = new Set([
  'ETIMEDOUT',
  'ESOCKETTIMEDOUT',
  'UND_ERR_CONNECT_TIMEOUT',
  'UND_ERR_HEADERS_TIMEOUT',
  'UND_ERR_BODY_TIMEOUT',
]);

const TLS_CODES = new Set([
  'SELF_SIGNED_CERT_IN_CHAIN',
  'DEPTH_ZERO_SELF_SIGNED_CERT',
  'UNABLE_TO_GET_ISSUER_CERT',
  'UNABLE_TO_GET_ISSUER_CERT_LOCALLY',
  'UNABLE_TO_VERIFY_LEAF_SIGNATURE',
  'CERT_HAS_EXPIRED',
  'CERT_NOT_YET_VALID',
  'CERT_UNTRUSTED',
  'ERR_TLS_CERT_ALTNAME_INVALID',
  'EPROTO',
  'UND_ERR_PROXY',
]);

const PERMISSION_CODES = new Set(['EACCES', 'EPERM']);
const DISK_CODES = new Set(['ENOSPC', 'EDQUOT']);
const READ_ONLY_CODES = new Set(['EROFS']);

interface ErrorLink {
  message: string;
  name: string | null;
  code: string | null;
  path: string | null;
  status: number | null;
}

function readLink(value: unknown): ErrorLink {
  if (typeof value !== 'object' || value === null) {
    return {
      message: String(value),
      name: null,
      code: null,
      path: null,
      status: null,
    };
  }
  const { message, name, code, path, status } = value as {
    message?: unknown;
    name?: unknown;
    code?: unknown;
    path?: unknown;
    status?: unknown;
  };
  const codeText = typeof code === 'string' ? code : null;
  return {
    message:
      typeof message === 'string' ? message || (codeText ?? '') : String(value),
    name: typeof name === 'string' ? name : null,
    code: codeText,
    path: typeof path === 'string' ? path : null,
    status: typeof status === 'number' ? status : null,
  };
}

/**
 * The error and its `cause` chain, outermost first, with an `AggregateError`'s
 * own errors after it — undici reports a dual-stack connect failure as one
 * whose message is empty.
 */
function chainOf(err: unknown): ErrorLink[] {
  const links: ErrorLink[] = [];
  let current: unknown = err;
  while (current !== undefined && current !== null && links.length < 8) {
    links.push(readLink(current));
    if (typeof current !== 'object') {
      break;
    }
    const { errors, cause } = current as { errors?: unknown; cause?: unknown };
    if (Array.isArray(errors)) {
      links.push(...errors.slice(0, 3).map(readLink));
    }
    current = cause;
  }
  return links;
}

const MESSAGE_REASONS: [RegExp, UpdateFailureReason][] = [
  [/no space left on device/i, 'disk-full'],
  [/operation not permitted|permission denied/i, 'no-permission'],
  [/read-only file system/i, 'not-installable-location'],
];

/** "fetch failed: getaddrinfo ENOTFOUND github.com", never the bare outer line. */
function unfold(links: readonly ErrorLink[]): string {
  const parts: string[] = [];
  for (const link of links) {
    const text = link.message.trim();
    if (text && !parts.some((part) => part.includes(text))) {
      parts.push(text);
    }
  }
  return parts.join(': ') || 'unknown error';
}

function isTlsCode(code: string): boolean {
  return (
    TLS_CODES.has(code) ||
    code.startsWith('ERR_TLS_') ||
    code.startsWith('ERR_SSL_') ||
    code.startsWith('CERT_')
  );
}

function reasonOfCode(code: string): UpdateFailureReason | null {
  if (OFFLINE_CODES.has(code)) {
    return 'offline';
  }
  if (TIMEOUT_CODES.has(code)) {
    return 'timeout';
  }
  if (isTlsCode(code)) {
    return 'proxy-or-certificate';
  }
  if (DISK_CODES.has(code)) {
    return 'disk-full';
  }
  if (PERMISSION_CODES.has(code)) {
    return 'no-permission';
  }
  if (READ_ONLY_CODES.has(code)) {
    return 'not-installable-location';
  }
  return null;
}

function reasonOfStatus(status: number): UpdateFailureReason {
  return status === 407 ? 'proxy-or-certificate' : 'http';
}

/**
 * Which class an update failure belongs to, with the system's own words for it.
 *
 * Read off the error chain rather than the outer message: undici reports every
 * network failure as "fetch failed" and keeps the reason in `cause`.
 */
export function classifyUpdateError(
  err: unknown,
  step: UpdateStep,
): ClassifiedFailure {
  const links = chainOf(err);
  const error = unfold(links);
  const path = links.find((link) => link.path !== null)?.path ?? null;
  const base = { error, path, neededBytes: null, freeBytes: null };

  if (err instanceof UpdateFailureError) {
    return {
      ...base,
      reason: err.reason,
      code: err.detail.code ?? null,
      path: err.detail.path ?? path,
      neededBytes: err.detail.neededBytes ?? null,
      freeBytes: err.detail.freeBytes ?? null,
    };
  }

  const status = links.find((link) => link.status !== null)?.status ?? null;
  if (status !== null) {
    return { ...base, reason: reasonOfStatus(status), code: `HTTP ${status}` };
  }

  for (const link of links) {
    const reason = link.code === null ? null : reasonOfCode(link.code);
    if (reason !== null) {
      return { ...base, reason, code: link.code };
    }
  }

  const code = links.find((link) => link.code !== null)?.code ?? null;
  if (
    links.some(
      (link) =>
        link.name === 'TimeoutError' || link.name === 'DownloadStalledError',
    )
  ) {
    return { ...base, reason: 'timeout', code };
  }
  for (const [pattern, reason] of MESSAGE_REASONS) {
    if (links.some((link) => pattern.test(link.message))) {
      return { ...base, reason, code };
    }
  }
  if (step === 'unpack') {
    return { ...base, reason: 'corrupt-archive', code };
  }
  return { ...base, reason: 'unknown', code };
}

const STEP_TEXT: Record<UpdateStep, (version: string) => string> = {
  check: () => 'Checking for updates',
  download: (v) => `Downloading Geniro ${v}`,
  verify: (v) => `Verifying the download of Geniro ${v}`,
  unpack: (v) => `Unpacking Geniro ${v}`,
  stage: (v) => `Preparing Geniro ${v}`,
  apply: (v) => `Putting Geniro ${v} in place`,
  relaunch: (v) => `Starting Geniro ${v}`,
};

const REASON_TEXT: Record<UpdateFailureReason, string> = {
  offline: 'Geniro could not reach GitHub.',
  timeout: 'the connection to GitHub stopped responding.',
  'proxy-or-certificate':
    'a proxy or security software blocked the secure connection to GitHub.',
  http: 'GitHub answered with an error.',
  'disk-full': 'there is not enough free disk space.',
  'no-permission':
    'Geniro is not allowed to change the folder it is installed in.',
  'not-installable-location':
    'this copy of Geniro runs from a place it cannot update — a disk image, a read-only or network volume, or a copy macOS opened in quarantine.',
  'checksum-mismatch':
    'the download does not match the checksum GitHub publishes for it.',
  'corrupt-archive':
    'the downloaded archive is damaged and could not be unpacked.',
  'missing-checksums':
    'this release publishes no checksum file, so Geniro will not install it.',
  'daemon-not-stopped': "Geniro's background service did not stop in time.",
  'migration-failed': 'its database could not be upgraded.',
  'already-running': 'another update is already in progress.',
  unknown: 'something unexpected went wrong.',
};

/** Whether a value read back from disk is a whole {@link UpdateFailure}. */
export function isUpdateFailure(value: unknown): value is UpdateFailure {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const f = value as Record<string, unknown>;
  const text = (key: string): boolean => typeof f[key] === 'string';
  const textOrNull = (key: string): boolean => f[key] === null || text(key);
  const countOrNull = (key: string): boolean =>
    f[key] === null || typeof f[key] === 'number';
  return (
    typeof f.step === 'string' &&
    Object.hasOwn(STEP_TEXT, f.step) &&
    typeof f.reason === 'string' &&
    Object.hasOwn(REASON_TEXT, f.reason) &&
    text('error') &&
    text('at') &&
    text('fromVersion') &&
    textOrNull('code') &&
    textOrNull('path') &&
    textOrNull('toVersion') &&
    countOrNull('neededBytes') &&
    countOrNull('freeBytes')
  );
}

const GB = 1024 ** 3;

function gigabytes(bytes: number): string {
  return `${Math.max(0.1, Math.ceil((bytes / GB) * 10) / 10)} GB`;
}

function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** "Downloading Geniro 1.5.0 failed: Geniro could not reach GitHub." */
export function updateFailureHeadline(failure: UpdateFailure): string {
  const step = STEP_TEXT[failure.step](failure.toVersion ?? 'the update');
  const reason = REASON_TEXT[failure.reason];
  const tail =
    failure.reason === 'http' && failure.code
      ? reason.replace(/\.$/, ` (${failure.code}).`)
      : reason;
  return `${step} failed: ${tail}`;
}

/** One line on what the user can do about it. */
export function updateFailureAdvice(failure: UpdateFailure): string {
  switch (failure.reason) {
    case 'offline':
      return 'Check your internet connection, proxy or VPN, then press Retry.';
    case 'timeout':
      return 'Check your connection, proxy or VPN, then press Retry — the download continues where it stopped.';
    case 'proxy-or-certificate':
      return 'Allow github.com and objects.githubusercontent.com in your proxy, VPN or antivirus, or download the installer manually.';
    case 'http':
      return 'Wait a few minutes and press Retry. If it keeps failing, download the installer manually.';
    case 'disk-full': {
      const short =
        failure.neededBytes !== null && failure.freeBytes !== null
          ? failure.neededBytes - failure.freeBytes
          : null;
      return short !== null && short > 0
        ? `Free at least ${gigabytes(short)} of disk space, then press Retry.`
        : 'Free some disk space, then press Retry.';
    }
    case 'no-permission':
      return 'Make sure Geniro is in /Applications and your account can change it. If macOS asked to let Geniro modify apps, allow it in System Settings → Privacy & Security → App Management, then press Retry — or download the installer manually.';
    case 'not-installable-location':
      return 'Quit Geniro, drag it into /Applications, open it from there and press Retry — or download the installer manually.';
    case 'checksum-mismatch':
      return 'Press Retry to download it again. If it keeps failing, something on your network changes downloads: download the installer manually.';
    case 'corrupt-archive':
      return 'Press Retry to download it again.';
    case 'missing-checksums':
      return 'Download the installer manually.';
    case 'daemon-not-stopped':
      return 'Quit Geniro with ⌘Q, wait a few seconds, open it again and press Retry.';
    case 'migration-failed':
      return 'Restart Geniro to try the upgrade again. If it keeps failing, copy the details and send them to the Geniro team.';
    case 'already-running':
      return 'Wait for it to finish. If another Geniro window is open, quit it first.';
    case 'unknown':
      return 'Press Retry. If it keeps failing, copy the details and download the installer manually.';
  }
}

/** The release page of a version, where the installer is listed. */
export function manualDownloadUrl(version: string | null): string {
  return version
    ? `https://github.com/geniro-io/geniro-app/releases/tag/v${version}`
    : 'https://github.com/geniro-io/geniro-app/releases/latest';
}

/** The plain-text block "Copy details" puts on the clipboard. */
export function updateFailureDetails(
  failure: UpdateFailure,
  environment: UpdateEnvironment,
): string {
  const lines: [string, string][] = [
    ['Problem', capitalize(updateFailureHeadline(failure))],
    ['Error', failure.error],
    ['Code', failure.code ?? '—'],
    ['Step', failure.step],
    ['Reason', failure.reason],
    ['Version', `${failure.fromVersion} → ${failure.toVersion ?? 'unknown'}`],
    ['Time', failure.at],
    ['System', `${environment.os}, ${environment.arch}`],
    ['Installed at', environment.installPath ?? 'not in an app bundle'],
    ['Path', failure.path ?? '—'],
    ['Update log', environment.logPath],
  ];
  if (failure.neededBytes !== null && failure.freeBytes !== null) {
    lines.push([
      'Disk space',
      `needs ${gigabytes(failure.neededBytes)}, ${gigabytes(failure.freeBytes)} free`,
    ]);
  }
  return lines.map(([label, value]) => `${label}: ${value}`).join('\n');
}
