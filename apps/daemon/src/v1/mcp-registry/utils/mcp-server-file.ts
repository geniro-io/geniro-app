import { Document, isMap, parseDocument } from 'yaml';

import {
  type McpServerFile,
  McpServerFileSchema,
  type McpSignInMethod,
} from '../mcp-registry.types';

const KEY_ORDER = [
  'name',
  'kind',
  'url',
  'transport',
  'command',
  'args',
  'env',
  'headers',
  'auth',
  'oauth',
  'enabled',
  'movedFrom',
] as const satisfies readonly (keyof McpServerFile)[];

export type McpServerRead =
  { ok: true; value: McpServerFile } | { ok: false; error: string };

/** One server file's text read and checked against its file name; never throws. */
export function readMcpServerText(text: string, name: string): McpServerRead {
  const doc = parseDocument(text);
  if (doc.errors.length > 0) {
    return {
      ok: false,
      error: `/: YAML parse error: ${doc.errors[0]!.message}`,
    };
  }
  const parsed = McpServerFileSchema.safeParse(doc.toJS() ?? {});
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const pointer =
      issue === undefined || issue.path.length === 0
        ? '/'
        : `/${issue.path.map(String).join('/')}`;
    return { ok: false, error: `${pointer}: ${issue?.message ?? 'invalid'}` };
  }
  if (parsed.data.name !== name) {
    return {
      ok: false,
      error: `/name: must be "${name}", the file's own name`,
    };
  }
  return { ok: true, value: parsed.data };
}

/**
 * The file's text for `server`, merged into `existing` when it is a YAML map
 * so the user's comments on untouched keys survive. Keys `server` leaves out
 * are removed.
 */
export function mcpServerFileText(
  server: McpServerFile,
  existing?: string | null,
): string {
  const plain = JSON.parse(JSON.stringify(server)) as Record<string, unknown>;
  const ordered: Record<string, unknown> = {};
  for (const key of KEY_ORDER) {
    if (plain[key] !== undefined) {
      ordered[key] = plain[key];
    }
  }
  if (existing) {
    const doc = parseDocument(existing);
    if (doc.errors.length === 0 && isMap(doc.contents)) {
      const current = doc.toJS() as Record<string, unknown>;
      for (const key of Object.keys(current)) {
        if (ordered[key] === undefined) {
          doc.delete(key);
        }
      }
      for (const key of KEY_ORDER) {
        if (
          ordered[key] !== undefined &&
          JSON.stringify(current[key]) !== JSON.stringify(ordered[key])
        ) {
          doc.set(key, ordered[key]);
        }
      }
      return doc.toString();
    }
  }
  return new Document(ordered).toString();
}

/** The names of the values kept in the Keychain rather than the file. */
export function secretNamesOf(server: McpServerFile): {
  env: string[];
  headers: string[];
} {
  const secret = (values: McpServerFile['env']): string[] =>
    Object.entries(values ?? {})
      .filter(([, value]) => typeof value !== 'string')
      .map(([key]) => key);
  return { env: secret(server.env), headers: secret(server.headers) };
}

/** The URL, or the command line as one string. */
export function targetOf(
  server: Pick<McpServerFile, 'kind' | 'url' | 'command' | 'args'>,
): string {
  return server.kind === 'remote'
    ? (server.url ?? '')
    : [server.command ?? '', ...(server.args ?? [])].join(' ').trim();
}

/** How a server is signed in to, as a row names it. */
export function signInOf(server: McpServerFile): McpSignInMethod {
  if (server.auth === 'oauth') {
    return 'oauth';
  }
  const secrets = secretNamesOf(server);
  if (secrets.headers.length > 0) {
    return 'header_key';
  }
  if (secrets.env.length > 0) {
    return 'env_secrets';
  }
  if (server.auth === 'unknown') {
    return 'unknown';
  }
  return server.auth === 'key' ? 'header_key' : 'none';
}
