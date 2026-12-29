/**
 * Whether an MCP server's env value is a key, kept in the Keychain, or a
 * setting written into its file: the Add form's Secret box starts from this.
 *
 * TWIN of `apps/daemon/src/v1/mcp-registry/utils/secret-like.ts`: everything
 * below this comment is byte-identical to it, which this file's spec checks.
 */
export const SECRET_NAME = /key|token|secret|passw|auth|sig|cookie/i;

const TOKEN_PREFIX =
  /^(?:sk-|sk_(?:live|test)_|[pr]k_(?:live|test)_|gh[pousr]_|github_pat_|glpat-|xox[abposr]-|npm_|lin_api_|hf_|ya29\.|AIza)[\w.-]{16,}$/;
const AWS_KEY_ID = /^(?:AKIA|ASIA)[0-9A-Z]{16}$/;
const JWT = /^eyJ[\w-]{8,}\.[\w-]{8,}\.[\w-]*$/;
const AUTH_SCHEME = /^(?:Bearer|Basic|Token)\s+\S{8,}$/i;
const RANDOM_SHAPE = /^[A-Za-z0-9+=_.-]{24,}$/;

const ENV_REFERENCE =
  /^(?:(?:Bearer|Basic|Token)\s+)?\$\{(?:env:)?[A-Za-z_]\w*\}$/i;

/** A value that only names a variable, filled when the server starts: it holds no key. */
export function isEnvReference(value: string): boolean {
  return ENV_REFERENCE.test(value.trim());
}

/** Whether an env value's name or the value itself says it is a key, not a setting. */
export function looksSecret(name: string, value: string): boolean {
  return (
    !isEnvReference(value) &&
    (SECRET_NAME.test(name) || looksLikeCredential(value.trim()))
  );
}

/** A token of a known format, a URL that carries a password or a key, or a long random string. */
export function looksLikeCredential(value: string): boolean {
  return (
    TOKEN_PREFIX.test(value) ||
    AWS_KEY_ID.test(value) ||
    JWT.test(value) ||
    AUTH_SCHEME.test(value) ||
    urlCarriesKey(value) ||
    looksRandom(value)
  );
}

function urlCarriesKey(value: string): boolean {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  return (
    url.password !== '' ||
    [...url.searchParams].some(
      ([key, param]) => param !== '' && SECRET_NAME.test(key),
    )
  );
}

/** Letters and digits mixed through the string, as a generated key is and a name, path or flag is not. */
function looksRandom(value: string): boolean {
  if (!RANDOM_SHAPE.test(value) || /^[.-]/.test(value)) {
    return false;
  }
  const kinds = [/[a-z]/g, /[A-Z]/g, /[0-9]/g].map(
    (kind) => (value.match(kind)?.length ?? 0) / value.length,
  );
  return (
    kinds.filter((share) => share >= 0.15).length >= 2 && entropy(value) >= 3
  );
}

/** Bits per character of the string's own character counts. */
function entropy(value: string): number {
  const counts = new Map<string, number>();
  for (const char of value) {
    counts.set(char, (counts.get(char) ?? 0) + 1);
  }
  let bits = 0;
  for (const count of counts.values()) {
    const p = count / value.length;
    bits -= p * Math.log2(p);
  }
  return bits;
}
