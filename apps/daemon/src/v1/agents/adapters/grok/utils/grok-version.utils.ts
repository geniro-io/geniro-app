import { GROK_VERSION_PATTERN } from '../grok.const';

/** The semver in `grok --version`'s first line, or null when the line is not grok's. */
export function parseGrokVersion(line: string | null): string | null {
  return line === null
    ? null
    : (GROK_VERSION_PATTERN.exec(line.trim())?.[1] ?? null);
}
