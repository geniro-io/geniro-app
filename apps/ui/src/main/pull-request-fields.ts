/** The computer the CLIs run on, in a sentence of main's: a server is no Mac. */
export const HERE = process.platform === 'darwin' ? 'this Mac' : 'this machine';

/** The Homebrew command that puts a CLI right on a Mac; null on a server, whose owner installs it their own way. */
export function brewCommand(
  verb: 'install' | 'upgrade',
  cli: 'gh' | 'glab',
): string[] | null {
  return process.platform === 'darwin' ? ['brew', verb, cli] : null;
}

export function objectOf(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

export function httpsUrlOrNull(value: unknown): string | null {
  return typeof value === 'string' && value.startsWith('https://')
    ? value
    : null;
}

/** A figure the CLI reported, or null — never a zero standing in for silence. */
export function numberOrNull(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

/** A time the CLI reported that a `Date` can read, or undefined. */
export function timeOrUndefined(value: unknown): string | undefined {
  return typeof value === 'string' && Number.isFinite(Date.parse(value))
    ? value
    : undefined;
}
