import { createHash } from 'node:crypto';

import {
  MCP_BLOCKED_HOSTS,
  MCP_SERVER_NAME_MAX,
  type McpServerFile,
  type McpSignInMethod,
} from '../mcp-registry.types';

/** One CLI's server definition, read into the fields every CLI shares. */
export interface CliMcpDefinition {
  kind: 'remote' | 'command';
  url?: string;
  transport: 'auto' | 'streamable-http' | 'sse';
  command?: string;
  args?: string[];
  env: Record<string, string>;
  headers: Record<string, string>;
  /** codex's `bearer_token_env_var`: a key the CLI reads from its environment. */
  keyFromEnvironment: boolean;
}

const SECRET_ENV =
  /key|token|secret|passw|credential|auth|private|dsn|database_url|connection/i;
const SECRET_HEADER = /authorization|token|key|secret|cookie|passw|auth/i;
/** `${VAR}` and the like: a value the CLI fills from its environment, not one written here. */
const REFERENCE = /^\$\{[^}]+\}$|^\$[A-Za-z_][A-Za-z0-9_]*$/;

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
      transport: 'auto',
      env: strings(definition.env),
      headers: {},
      keyFromEnvironment: false,
    };
  }
  return null;
}

export function isSecretValueName(
  where: 'env' | 'header',
  name: string,
): boolean {
  return (where === 'env' ? SECRET_ENV : SECRET_HEADER).test(name);
}

/** A secret value the CLI's file itself holds, so Copy key can take it. */
export function isLiteralSecret(value: string): boolean {
  return value.length > 0 && !REFERENCE.test(value);
}

/** The secret values written in the definition, by where they go. */
export function literalSecretsOf(definition: CliMcpDefinition): {
  env: Record<string, string>;
  headers: Record<string, string>;
} {
  const pick = (where: 'env' | 'header', values: Record<string, string>) =>
    Object.fromEntries(
      Object.entries(values).filter(
        ([name, value]) =>
          isSecretValueName(where, name) && isLiteralSecret(value),
      ),
    );
  return {
    env: pick('env', definition.env),
    headers: pick('header', definition.headers),
  };
}

export function cliSignInOf(definition: CliMcpDefinition): McpSignInMethod {
  if (definition.kind === 'remote') {
    const keyed =
      definition.keyFromEnvironment ||
      Object.keys(definition.headers).some((name) =>
        isSecretValueName('header', name),
      );
    return keyed ? 'header_key' : 'oauth';
  }
  return Object.keys(definition.env).some((name) =>
    isSecretValueName('env', name),
  )
    ? 'env_secrets'
    : 'none';
}

/** One registry file for a definition, secrets replaced by marks. */
export function registryFileOf(
  name: string,
  definition: CliMcpDefinition,
  movedFrom: McpServerFile['movedFrom'],
): McpServerFile {
  const marked = (where: 'env' | 'header', values: Record<string, string>) =>
    Object.keys(values).length === 0
      ? undefined
      : Object.fromEntries(
          Object.entries(values).map(([key, value]) => [
            key,
            isSecretValueName(where, key) ? { secret: true as const } : value,
          ]),
        );
  const signIn = cliSignInOf(definition);
  return {
    name,
    kind: definition.kind,
    ...(definition.kind === 'remote'
      ? {
          url: definition.url,
          transport: definition.transport,
          headers: marked('header', definition.headers),
        }
      : {
          command: definition.command,
          args: definition.args?.length ? definition.args : undefined,
          env: marked('env', definition.env),
        }),
    auth:
      signIn === 'oauth' ? 'oauth' : signIn === 'header_key' ? 'key' : 'none',
    enabled: true,
    movedFrom,
  };
}

/** Stable for one URL, or one command line. */
export function discoveredKeyOf(definition: CliMcpDefinition): string {
  const identity =
    definition.kind === 'remote'
      ? `remote ${(definition.url ?? '').replace(/\/+$/, '')}`
      : `command ${JSON.stringify([definition.command, ...(definition.args ?? [])])}`;
  return createHash('sha256').update(identity).digest('hex').slice(0, 16);
}

/** A CLI's server name made a registry name (D16 of the registry's rules). */
export function registryNameOf(name: string): string {
  const cleaned = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, MCP_SERVER_NAME_MAX)
    .replace(/-+$/, '');
  return cleaned.length > 0 ? cleaned : 'server';
}

/** Why a server cannot move, or null. */
export function blockedReasonOf(definition: CliMcpDefinition): string | null {
  if (definition.kind !== 'remote' || definition.url === undefined) {
    return null;
  }
  try {
    return MCP_BLOCKED_HOSTS[new URL(definition.url).hostname] ?? null;
  } catch {
    return null;
  }
}
