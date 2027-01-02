import { createHash } from 'node:crypto';

import { HOST_NOUN } from '../../../utils/host-noun';
import {
  MCP_BLOCKED_HOSTS,
  MCP_SERVER_NAME_MAX,
  type McpServerFile,
  type McpSignInMethod,
} from '../mcp-registry.types';
import { looksSecret } from './secret-like';
import { maskKeysInUrl } from './url-key';

/** One CLI's server definition, read into the fields every CLI shares. */
export interface CliMcpDefinition {
  kind: 'remote' | 'command';
  url?: string;
  transport: 'auto' | 'streamable-http' | 'sse';
  command?: string;
  args?: string[];
  /** The folder a command runs from, as the CLI wrote it: `.` or a path, relative to the config file's folder. */
  cwd?: string;
  /** Set by discovery when the command is a path that is not a file on this Mac; the command stays as written. */
  commandMissing?: boolean;
  /** Set by discovery when the command is a path found on this Mac: the absolute path a moved file runs. The command stays as written, so its address is the CLI's. */
  resolvedCommand?: string;
  env: Record<string, string>;
  headers: Record<string, string>;
  /** codex's `bearer_token_env_var`: a key the CLI reads from its environment. */
  keyFromEnvironment: boolean;
}

/** `${VAR}` and the like, anywhere in a value: the CLI fills it from its environment, so the file holds no key. */
const REFERENCE = /\$\{[^}]+\}|\$[A-Za-z_][A-Za-z0-9_]*/;
const KEY_FLAG =
  /^--?(?:api[-_]?key|access[-_]?token|token|secret|password|auth(?:orization)?)(?:=|$)/i;

function strings(value: unknown): Record<string, string> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return {};
  }
  return Object.fromEntries(
    Object.entries(value).filter(
      (entry): entry is [string, string] => typeof entry[1] === 'string',
    ),
  );
}

/**
 * The fields claude (`type`, `headers`), cursor and codex (`http_headers`,
 * `bearer_token_env_var`) write for one server; null for a definition that
 * names neither a URL nor a command.
 */
export function readCliMcpDefinition(
  definition: Readonly<Record<string, unknown>>,
): CliMcpDefinition | null {
  const url = typeof definition.url === 'string' ? definition.url : undefined;
  const command =
    typeof definition.command === 'string' ? definition.command : undefined;
  const type = typeof definition.type === 'string' ? definition.type : null;
  if (url !== undefined && /^https?:\/\//.test(url)) {
    return {
      kind: 'remote',
      url,
      transport:
        type === 'sse'
          ? 'sse'
          : type === 'http' || type === 'streamable-http'
            ? 'streamable-http'
            : 'auto',
      env: {},
      headers: {
        ...strings(definition.headers),
        ...strings(definition.http_headers),
      },
      keyFromEnvironment:
        typeof definition.bearer_token_env_var === 'string' ||
        Object.keys(strings(definition.env_http_headers)).length > 0,
    };
  }
  if (command !== undefined && command.length > 0) {
    const args = Array.isArray(definition.args)
      ? definition.args.filter((arg): arg is string => typeof arg === 'string')
      : [];
    return {
      kind: 'command',
      command,
      args,
      ...(typeof definition.cwd === 'string' ? { cwd: definition.cwd } : {}),
      transport: 'auto',
      env: strings(definition.env),
      headers: {},
      keyFromEnvironment: false,
    };
  }
  return null;
}

/**
 * Whether a value written in the CLI's config is a secret, kept only in the
 * Keychain: an env or header value that looks like a key by its name or its
 * value. A reference the CLI fills from its environment is no secret of the
 * file's.
 */
function isSecretValue(name: string, value: string): boolean {
  if (value.length === 0 || REFERENCE.test(value)) {
    return false;
  }
  return looksSecret(name, value);
}

/** A header the file keeps in the Keychain: a key, or one written empty for a key to fill in. */
function secretHeader(name: string, value: string): boolean {
  return value === '' || isSecretValue(name, value);
}

/** The secret values written in the definition, by where they go. */
export function literalSecretsOf(definition: CliMcpDefinition): {
  env: Record<string, string>;
  headers: Record<string, string>;
} {
  const pick = (values: Record<string, string>) =>
    Object.fromEntries(
      Object.entries(values).filter(([name, value]) =>
        isSecretValue(name, value),
      ),
    );
  return {
    env: pick(definition.env),
    headers: pick(definition.headers),
  };
}

/** OAuth only on the CLI's own sign-in record: a remote server with no key may need no sign-in at all. */
export function cliSignInOf(
  definition: CliMcpDefinition,
  needsSignIn: boolean,
): McpSignInMethod {
  if (definition.kind === 'remote') {
    return definition.keyFromEnvironment ||
      Object.entries(definition.headers).some(
        ([name, value]) => secretHeader(name, value) || REFERENCE.test(value),
      )
      ? 'header_key'
      : needsSignIn
        ? 'oauth'
        : 'unknown';
  }
  return Object.entries(definition.env).some(
    ([name, value]) => isSecretValue(name, value) || REFERENCE.test(value),
  )
    ? 'env_secrets'
    : 'none';
}

/** One registry file for a definition, secrets replaced by marks. */
export function registryFileOf(
  name: string,
  definition: CliMcpDefinition,
  signIn: McpSignInMethod,
  movedFrom: McpServerFile['movedFrom'],
): McpServerFile {
  const marked = (values: Record<string, string>) =>
    Object.keys(values).length === 0
      ? undefined
      : Object.fromEntries(
          Object.entries(values).map(([key, value]) => [
            key,
            isSecretValue(key, value) ? { secret: true as const } : value,
          ]),
        );
  const headers = {
    ...(definition.keyFromEnvironment ? { Authorization: '' } : {}),
    ...definition.headers,
  };
  return {
    name,
    kind: definition.kind,
    ...(definition.kind === 'remote'
      ? {
          url: definition.url,
          transport: definition.transport,
          headers:
            Object.keys(headers).length === 0
              ? undefined
              : Object.fromEntries(
                  Object.entries(headers).map(([key, value]) => [
                    key,
                    secretHeader(key, value)
                      ? { secret: true as const }
                      : value,
                  ]),
                ),
        }
      : {
          command: definition.resolvedCommand ?? definition.command,
          args: definition.args?.length ? definition.args : undefined,
          env: marked(definition.env),
        }),
    auth:
      signIn === 'oauth' || signIn === 'unknown'
        ? signIn
        : signIn === 'header_key'
          ? 'key'
          : 'none',
    enabled: true,
    movedFrom,
  };
}

/** Stable for one URL, or one command line — a CLI's definition or a registry file alike. */
export function discoveredKeyOf(
  definition: Pick<CliMcpDefinition, 'kind' | 'url' | 'command' | 'args'>,
): string {
  const identity =
    definition.kind === 'remote'
      ? `remote ${(definition.url ?? '').replace(/\/+$/, '')}`
      : `command ${JSON.stringify([definition.command, ...(definition.args ?? [])])}`;
  return createHash('sha256').update(identity).digest('hex').slice(0, 16);
}

/** Claude's name for a plugin's server, `plugin:<plugin>:<server>`: the registry keeps the server's own name. */
const PLUGIN_SERVER_NAME = /^plugin:[^:]*:/;

/** A CLI's server name made a registry name (D16 of the registry's rules). */
export function registryNameOf(name: string): string {
  const cleaned = name
    .replace(PLUGIN_SERVER_NAME, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, MCP_SERVER_NAME_MAX)
    .replace(/-+$/, '');
  return cleaned.length > 0 ? cleaned : 'server';
}

/** A registry name with a number after it, the name cut so the number always fits: each number gives another name. */
export function numberedRegistryName(name: string, number: number): string {
  const tail = `-${number}`;
  return `${name.slice(0, MCP_SERVER_NAME_MAX - tail.length).replace(/[-_]+$/, '')}${tail}`;
}

/** A key written into a server's address or command line. */
export function keyInDefinitionOf(definition: CliMcpDefinition): boolean {
  if (definition.kind === 'command') {
    return (definition.args ?? []).some((arg) => KEY_FLAG.test(arg));
  }
  const url = parseUrl(definition.url);
  return (
    url !== null &&
    (url.username !== '' || url.password !== '' || maskKeysInUrl(url, MASK))
  );
}

function missingCommandReason(command: string): string {
  return `Its command ${command} is not found on this ${HOST_NOUN}.`;
}

/** Why a server cannot move, or null: a catalog-only host, or a key written into its address or command line. */
export function blockedReasonOf(definition: CliMcpDefinition): string | null {
  if (definition.kind === 'remote') {
    const host = parseUrl(definition.url)?.hostname;
    const catalogOnly =
      host === undefined ? undefined : MCP_BLOCKED_HOSTS[host];
    if (catalogOnly !== undefined) {
      return catalogOnly;
    }
  }
  if (definition.commandMissing === true) {
    return missingCommandReason(definition.command ?? '');
  }
  if (!keyInDefinitionOf(definition)) {
    return null;
  }
  return definition.kind === 'command'
    ? 'Its command line holds a key, so Geniro does not copy it.'
    : 'Its address holds a key, so Geniro does not copy it.';
}

const MASK = '•••';

/** The URL or command line to show, with any key in an address masked. */
export function displayTargetOf(definition: CliMcpDefinition): string {
  if (definition.kind === 'command') {
    const parts = [definition.command ?? '', ...(definition.args ?? [])];
    return parts
      .map((part, index) =>
        KEY_FLAG.test(part)
          ? part.replace(/=.*$/, `=${MASK}`)
          : index > 0 &&
              /^--?[^=]+$/.test(parts[index - 1]!) &&
              KEY_FLAG.test(parts[index - 1]!)
            ? MASK
            : part,
      )
      .join(' ')
      .trim();
  }
  const url = parseUrl(definition.url);
  if (url === null) {
    return definition.url ?? '';
  }
  if (url.username !== '' || url.password !== '') {
    url.username = MASK;
    url.password = '';
  }
  maskKeysInUrl(url, MASK);
  return url.toString().replaceAll(encodeURIComponent(MASK), MASK);
}

function parseUrl(value: string | undefined): URL | null {
  try {
    return value === undefined ? null : new URL(value);
  } catch {
    return null;
  }
}
