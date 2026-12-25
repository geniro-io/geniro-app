const VERSION =
  /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?/;

interface ParsedVersion {
  core: [number, number, number];
  /** Pre-release identifiers (`beta.2` → `['beta', '2']`); empty for a release. */
  pre: string[];
}

function parse(value: string): ParsedVersion | null {
  const m = VERSION.exec(value.trim());
  if (!m) {
    return null;
  }
  return {
    core: [Number(m[1]), Number(m[2]), Number(m[3])],
    pre: m[4] === undefined ? [] : m[4].split('.'),
  };
}

/** The version's leading number: "2.1.332 (Claude Code)" reads "2.1.332". */
export function leadingVersion(version: string): string {
  return /\d+(?:\.\d+)+/.exec(version)?.[0] ?? version;
}

/** Parse `1.2.3` / `v1.2.3-beta.4` into its `[major, minor, patch]` tuple, or null. */
export function parseVersion(value: string): [number, number, number] | null {
  return parse(value)?.core ?? null;
}

/** The version without the tag's leading `v`, pre-release kept (`1.2.3-beta.4`); null when unparseable. */
export function normalizeVersion(value: string): string | null {
  const parsed = parse(value);
  if (parsed === null) {
    return null;
  }
  const core = parsed.core.join('.');
  return parsed.pre.length === 0 ? core : `${core}-${parsed.pre.join('.')}`;
}

/** A pre-release such as `1.449.0-beta.2`; false for a release or an unparseable value. */
export function isPrerelease(value: string): boolean {
  return (parse(value)?.pre.length ?? 0) > 0;
}

function compareIdentifiers(a: string, b: string): number {
  const numericA = /^\d+$/.test(a);
  const numericB = /^\d+$/.test(b);
  if (numericA && numericB) {
    return Number(a) - Number(b);
  }
  if (numericA !== numericB) {
    return numericA ? -1 : 1;
  }
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * Semver order: numeric per component, so `1.10.0` sorts after `1.9.0`, and a
 * pre-release before its release (`1.449.0-beta.10` < `1.449.0`), its
 * identifiers compared numerically when both are numbers. Negative when `a` is
 * older, positive when newer, 0 when equal or when either side is unparseable.
 */
export function compareVersions(a: string, b: string): number {
  const left = parse(a);
  const right = parse(b);
  if (!left || !right) {
    return 0;
  }
  for (let i = 0; i < 3; i += 1) {
    const diff = left.core[i]! - right.core[i]!;
    if (diff !== 0) {
      return diff;
    }
  }
  if (left.pre.length === 0 || right.pre.length === 0) {
    return right.pre.length - left.pre.length;
  }
  const length = Math.max(left.pre.length, right.pre.length);
  for (let i = 0; i < length; i += 1) {
    const l = left.pre[i];
    const r = right.pre[i];
    if (l === undefined || r === undefined) {
      return l === undefined ? -1 : 1;
    }
    const diff = compareIdentifiers(l, r);
    if (diff !== 0) {
      return diff;
    }
  }
  return 0;
}

/**
 * Is `candidate` a newer release than `current`? An unparseable version on
 * either side answers `false`: refusing to update is the safe reading of "we
 * cannot tell".
 */
export function isNewerVersion(candidate: string, current: string): boolean {
  if (!parse(candidate) || !parse(current)) {
    return false;
  }
  return compareVersions(candidate, current) > 0;
}
