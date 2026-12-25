/**
 * TWIN PARSER: `apps/ui/src/shared/commit-identity.ts`.
 *
 * How a team member signs the commits its agent makes: the name and address
 * built from the user's templates, the co-author trailer within commitlint's
 * footer line limit, and the env a member's process gets for it. The Settings
 * preview and the commits list build and read the same lines on the UI side,
 * so both copies run `__tests__/commit-identity-cases.json`.
 */

export const COMMIT_ATTRIBUTION_MODES = ['off', 'coauthor', 'author'] as const;
export type CommitAttributionMode = (typeof COMMIT_ATTRIBUTION_MODES)[number];

export const DEFAULT_COMMIT_NAME_TEMPLATE = '{name} ({team})';
export const DEFAULT_COMMIT_ADDRESS_TEMPLATE =
  '{member}.{team}@agents.geniro.invalid';
/** An address template names each member, or every member would sign with one address. */
export const COMMIT_MEMBER_PLACEHOLDER = '{member}';
export const COMMIT_TEMPLATE_MAX_LENGTH = 200;
export const COMMIT_ADDRESS_MAX_LENGTH = 254;
/** commitlint's `footer-max-line-length` in config-conventional, held in UTF-8 bytes so a byte-counting hook (BSD awk) passes it too. */
export const COMMIT_TRAILER_MAX_LENGTH = 100;
export const COAUTHOR_TRAILER_KEY = 'Co-authored-by';
export const AGENT_TRAILER_KEY = 'Geniro-Agent';

/** Not `GENIRO_`-prefixed: `buildChildEnv` strips those, and the guard's git wrapper reads it. */
export const COMMIT_TRAILERS_ENV = '__GENIRO_COMMIT_TRAILERS';
export const GIT_AUTHOR_NAME_ENV = 'GIT_AUTHOR_NAME';
export const GIT_AUTHOR_EMAIL_ENV = 'GIT_AUTHOR_EMAIL';

const LOCAL_PART_MAX_LENGTH = 64;
const ELLIPSIS = '...';
const UTF8 = new TextEncoder();
const MIN_NAME_ROOM = 4;

export interface CommitAttributionSettings {
  mode: CommitAttributionMode;
  nameTemplate: string;
  addressTemplate: string;
  agentTrailer: boolean;
}

export const DEFAULT_COMMIT_ATTRIBUTION: CommitAttributionSettings = {
  mode: 'coauthor',
  nameTemplate: DEFAULT_COMMIT_NAME_TEMPLATE,
  addressTemplate: DEFAULT_COMMIT_ADDRESS_TEMPLATE,
  agentTrailer: false,
};

export interface CommitMemberFacts {
  memberId: string;
  memberName: string;
  teamName: string;
  teamSlug: string;
  commitEmail?: string | null;
  agent?: string | null;
  model?: string | null;
}

export interface CommitIdentity {
  name: string;
  address: string;
  trailers: string[];
  authorName: string | null;
}

/** The narrowest level that chose wins: the project, then the team, then the app. */
export function resolveCommitAttributionMode(
  app: CommitAttributionMode,
  project: CommitAttributionMode | null,
  team: CommitAttributionMode | null,
): CommitAttributionMode {
  return project ?? team ?? app;
}

export function isCommitAttributionMode(
  value: unknown,
): value is CommitAttributionMode {
  return (
    typeof value === 'string' &&
    (COMMIT_ATTRIBUTION_MODES as readonly string[]).includes(value)
  );
}

function cleanText(value: string): string {
  return (
    value
      // eslint-disable-next-line no-control-regex -- control characters are what a commit name may not carry
      .replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029<>]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
  );
}

/** One address piece: lower-case ASCII letters, digits and dashes. */
export function addressSlug(value: string): string {
  return value
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export function isCommitAddress(value: string): boolean {
  return (
    value.length <= COMMIT_ADDRESS_MAX_LENGTH &&
    // eslint-disable-next-line no-control-regex -- control characters are what an address may not carry
    /^[^\s<>@\u0000-\u001f\u007f]+@[^\s<>@.\u0000-\u001f\u007f]+(\.[^\s<>@.\u0000-\u001f\u007f]+)+$/.test(
      value,
    )
  );
}

function fill(template: string, values: Record<string, string>): string {
  return template.replace(/\{(\w+)\}/g, (whole, key: string) =>
    Object.hasOwn(values, key) ? values[key]! : whole,
  );
}

function nameValues(facts: CommitMemberFacts, team: string) {
  return {
    name: facts.memberName,
    team,
    agent: facts.agent ?? '',
    model: facts.model ?? '',
  };
}

function tidyName(value: string): string {
  return cleanText(value)
    .replace(/\(\s*\)|\[\s*\]/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[\s·\-–—|,:]+|[\s·\-–—|,:]+$/g, '')
    .trim();
}

/** The member's name as the user's template words it. */
export function commitName(template: string, facts: CommitMemberFacts): string {
  return (
    tidyName(fill(template, nameValues(facts, facts.teamName))) ||
    cleanText(facts.memberName) ||
    facts.memberId
  );
}

/** FNV-1a, so an id with no Latin letters still gets an address of its own. */
function shortHash(value: string): string {
  let hash = 0x811c9dc5;
  for (const char of value) {
    hash ^= char.codePointAt(0)!;
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(36);
}

function addressPiece(value: string, prefix: string): string {
  return addressSlug(value) || `${prefix}${shortHash(value)}`;
}

function generatedAddress(template: string, facts: CommitMemberFacts): string {
  const filled = fill(template, {
    member: addressPiece(facts.memberId, 'm'),
    team: addressPiece(facts.teamSlug, 't'),
  });
  const at = filled.lastIndexOf('@');
  if (at < 0) {
    return filled;
  }
  const local = filled
    .slice(0, at)
    .slice(0, LOCAL_PART_MAX_LENGTH)
    .replace(/[.-]+$/, '');
  return `${local}@${filled.slice(at + 1)}`;
}

/** The member's own address when it set a valid one, else the template's, else the default's. */
export function commitAddress(
  template: string,
  facts: CommitMemberFacts,
): string {
  const own = facts.commitEmail?.trim() ?? '';
  if (own !== '' && isCommitAddress(own)) {
    return own;
  }
  const filled = generatedAddress(template, facts);
  return isCommitAddress(filled)
    ? filled
    : generatedAddress(DEFAULT_COMMIT_ADDRESS_TEMPLATE, facts);
}

/**
 * A commit line's length in UTF-8 bytes: what a byte-counting hook (BSD awk)
 * measures, and never fewer than the UTF-16 units commitlint counts.
 */
export function commitLineLength(value: string): number {
  return UTF8.encode(value).length;
}

/** Cut to `bytes` UTF-8 bytes with an ASCII ellipsis, never inside a character. */
function cut(value: string, bytes: number): string {
  if (commitLineLength(value) <= bytes) {
    return value;
  }
  let kept = '';
  let used = 0;
  for (const char of value) {
    const size = commitLineLength(char);
    if (used + size > bytes - ELLIPSIS.length) {
      break;
    }
    kept += char;
    used += size;
  }
  return `${kept.trimEnd()}${ELLIPSIS}`;
}

function coAuthorLine(name: string, address: string): string {
  return `${COAUTHOR_TRAILER_KEY}: ${name} <${address}>`;
}

/**
 * The co-author trailer within {@link COMMIT_TRAILER_MAX_LENGTH}: a long line
 * loses the team first, then the end of the name; the address is never cut.
 */
export function coAuthorTrailer(
  template: string,
  facts: CommitMemberFacts,
  address: string,
): string {
  const full = coAuthorLine(commitName(template, facts), address);
  if (commitLineLength(full) <= COMMIT_TRAILER_MAX_LENGTH) {
    return full;
  }
  const withoutTeam =
    tidyName(fill(template, nameValues(facts, ''))) ||
    cleanText(facts.memberName) ||
    facts.memberId;
  const shorter = coAuthorLine(withoutTeam, address);
  if (commitLineLength(shorter) <= COMMIT_TRAILER_MAX_LENGTH) {
    return shorter;
  }
  const room =
    COMMIT_TRAILER_MAX_LENGTH - commitLineLength(coAuthorLine('', address));
  return coAuthorLine(
    room < MIN_NAME_ROOM ? withoutTeam : cut(withoutTeam, room),
    address,
  );
}

/** `Geniro-Agent: claude · Opus 5.5`, or null when the turn names no CLI. */
export function agentTrailer(facts: CommitMemberFacts): string | null {
  const agent = cleanText(facts.agent ?? '');
  if (agent === '') {
    return null;
  }
  const model = cleanText(facts.model ?? '');
  return `${AGENT_TRAILER_KEY}: ${model === '' ? agent : `${agent} · ${model}`}`;
}

/** What a member's commits carry under these settings; null when marking is off. */
export function commitIdentity(
  settings: CommitAttributionSettings,
  facts: CommitMemberFacts,
): CommitIdentity | null {
  if (settings.mode === 'off') {
    return null;
  }
  const name = commitName(settings.nameTemplate, facts);
  const address = commitAddress(settings.addressTemplate, facts);
  const agent = settings.agentTrailer ? agentTrailer(facts) : null;
  const trailers = [
    ...(settings.mode === 'coauthor'
      ? [coAuthorTrailer(settings.nameTemplate, facts, address)]
      : []),
    ...(agent === null ? [] : [agent]),
  ];
  return {
    name,
    address,
    trailers,
    authorName: settings.mode === 'author' ? name : null,
  };
}

/** The env a member's CLI and its shells get; empty when marking is off. */
export function commitIdentityEnv(
  settings: CommitAttributionSettings,
  facts: CommitMemberFacts,
): Record<string, string> {
  const identity = commitIdentity(settings, facts);
  if (identity === null) {
    return {};
  }
  return {
    ...(identity.trailers.length === 0
      ? {}
      : { [COMMIT_TRAILERS_ENV]: identity.trailers.join('\n') }),
    ...(identity.authorName === null
      ? {}
      : {
          [GIT_AUTHOR_NAME_ENV]: identity.authorName,
          [GIT_AUTHOR_EMAIL_ENV]: identity.address,
        }),
  };
}

/** A run's stored snapshot (`Run.commitIdentity`), or null for none or an unreadable one. */
export function readCommitAttributionSnapshot(
  json: string | null,
): CommitAttributionSettings | null {
  if (json === null) {
    return null;
  }
  try {
    const value: unknown = JSON.parse(json);
    if (typeof value !== 'object' || value === null) {
      return null;
    }
    const record = value as Record<string, unknown>;
    if (
      !isCommitAttributionMode(record.mode) ||
      typeof record.nameTemplate !== 'string' ||
      typeof record.addressTemplate !== 'string' ||
      typeof record.agentTrailer !== 'boolean'
    ) {
      return null;
    }
    return {
      mode: record.mode,
      nameTemplate: record.nameTemplate,
      addressTemplate: record.addressTemplate,
      agentTrailer: record.agentTrailer,
    };
  } catch {
    return null;
  }
}
