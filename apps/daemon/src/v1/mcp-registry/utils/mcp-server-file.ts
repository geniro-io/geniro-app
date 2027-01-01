import { orderedYamlText, yamlValue } from '../../../utils/yaml-merge';
import {
  type McpServerFile,
  McpServerFileSchema,
  type McpServerInput,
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

type SecretsByPlace = Record<'env' | 'headers', Record<string, string>>;

export type McpServerRead =
  { ok: true; value: McpServerFile } | { ok: false; error: string };

/** One server file's text read and checked against its file name; never throws. */
export function readMcpServerText(text: string, name: string): McpServerRead {
  const read = yamlValue(text);
  if (!read.ok) {
    return { ok: false, error: `/: YAML parse error: ${read.error}` };
  }
  const parsed = McpServerFileSchema.safeParse(read.value ?? {});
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

/** The file's text for `server`, the user's comments in `existing` kept (`orderedYamlText`). */
export function mcpServerFileText(
  server: McpServerFile,
  existing?: string | null,
): string {
  return orderedYamlText(server, KEY_ORDER, existing);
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

/** The file for an Add or an Edit, the secret values that go to the Keychain, and the stored ones it renames (new name to old). `scopes` is what its sign-in asks for, when Geniro adds the server itself. */
export function mcpServerFileOf(
  name: string,
  input: McpServerInput,
  current: McpServerFile | null,
  scopes?: readonly string[],
): {
  file: McpServerFile;
  secrets: SecretsByPlace;
  renamed: SecretsByPlace;
} {
  const secrets: SecretsByPlace = { env: {}, headers: {} };
  const renamed: SecretsByPlace = { env: {}, headers: {} };
  const values = (
    entries: McpServerInput['env'],
    place: keyof SecretsByPlace,
    previous: McpServerFile['env'],
  ): McpServerFile['env'] => {
    if (entries === undefined || Object.keys(entries).length === 0) {
      return undefined;
    }
    const out: NonNullable<McpServerFile['env']> = {};
    for (const [key, entry] of Object.entries(entries)) {
      if (entry.secret) {
        out[key] = { secret: true };
        if (entry.value !== null && entry.value.length > 0) {
          secrets[place][key] = entry.value;
        } else if (entry.storedAs !== undefined && entry.storedAs !== key) {
          renamed[place][key] = entry.storedAs;
        }
      } else {
        const kept = previous?.[key];
        out[key] = entry.value ?? (typeof kept === 'string' ? kept : '');
      }
    }
    return out;
  };
  const remote = input.kind === 'remote';
  const file: McpServerFile = {
    name,
    kind: input.kind,
    ...(remote
      ? {
          url: input.url,
          transport: input.transport ?? 'auto',
          headers: values(input.headers, 'headers', current?.headers),
        }
      : {
          command: input.command,
          args: input.args?.length ? input.args : undefined,
          env: values(input.env, 'env', current?.env),
        }),
    auth: input.auth,
    ...(scopes !== undefined
      ? { oauth: { scopes: [...scopes] } }
      : current?.oauth
        ? { oauth: current.oauth }
        : {}),
    enabled: input.enabled ?? current?.enabled ?? true,
    ...(current?.movedFrom ? { movedFrom: current.movedFrom } : {}),
  };
  return { file, secrets, renamed };
}
