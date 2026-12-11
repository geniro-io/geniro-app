import { redactSecrets } from '../../diagnostics/utils/redact';
import type {
  McpAgentRefusal,
  McpAgentSaveArgs,
  McpDiscoveredList,
  McpRegistryServer,
  McpServerFile,
  McpServerInput,
} from '../mcp-registry.types';
import { secretNamesOf, signInOf, targetOf } from './mcp-server-file';
import { looksLikeCredential, looksSecret, SECRET_NAME } from './secret-like';

/** What stands in an agent's view for a value that looks like a key. */
export const MCP_HIDDEN_VALUE = '***';

/**
 * A URL or command line as an agent may read it: a password, a key-like
 * query value or argument, and every registered secret masked.
 */
export function maskedTarget(target: string): string {
  const words = target.split(/(\s+)/);
  let afterSecretFlag = false;
  const masked = words.map((word) => {
    if (word.trim() === '') {
      return word;
    }
    const out = afterSecretFlag ? MCP_HIDDEN_VALUE : maskedWord(word);
    afterSecretFlag = /^--?[\w-]+$/.test(word) && SECRET_NAME.test(word);
    return out;
  });
  return redactSecrets(masked.join(''));
}

function maskedWord(word: string): string {
  if (/^https?:\/\//.test(word)) {
    return maskedUrl(word);
  }
  const equals = word.indexOf('=');
  if (equals > 0) {
    const name = word.slice(0, equals);
    const value = word.slice(equals + 1);
    return looksSecret(name, value) ? `${name}=${MCP_HIDDEN_VALUE}` : word;
  }
  return looksLikeCredential(word) ? MCP_HIDDEN_VALUE : word;
}

function maskedUrl(word: string): string {
  let url: URL;
  try {
    url = new URL(word);
  } catch {
    return looksLikeCredential(word) ? MCP_HIDDEN_VALUE : word;
  }
  let changed = false;
  if (
    url.username !== '' &&
    (url.password === '' || looksLikeCredential(decodedSegment(url.username)))
  ) {
    url.username = MCP_HIDDEN_VALUE;
    changed = true;
  }
  if (url.password !== '') {
    url.password = MCP_HIDDEN_VALUE;
    changed = true;
  }
  const segments = url.pathname.split('/');
  const maskedSegments = segments.map((segment) =>
    looksLikeCredential(decodedSegment(segment)) ? MCP_HIDDEN_VALUE : segment,
  );
  if (maskedSegments.some((segment, index) => segment !== segments[index])) {
    url.pathname = maskedSegments.join('/');
    changed = true;
  }
  for (const [key, value] of [...url.searchParams]) {
    if (value !== '' && (SECRET_NAME.test(key) || looksLikeCredential(value))) {
      url.searchParams.set(key, MCP_HIDDEN_VALUE);
      changed = true;
    }
  }
  return changed ? decodeURIComponent(url.toString()) : word;
}

function decodedSegment(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

const URL_IN_TEXT = /https?:\/\/[^\s"'<>()`]+/g;

/**
 * Free text an agent may read, such as a connection problem: every URL in it
 * masked as a target is, then each word as a command line's would be.
 */
export function maskedText(text: string): string {
  let masked = '';
  let from = 0;
  for (const match of text.matchAll(URL_IN_TEXT)) {
    masked += maskedTarget(text.slice(from, match.index)) + maskedUrl(match[0]);
    from = match.index + match[0].length;
  }
  return redactSecrets(masked + maskedTarget(text.slice(from)));
}

/** One registry server as `read_mcp_servers` hands it to an agent: no file text, no values. */
export interface McpAgentServerView {
  name: string;
  where: 'global' | 'project';
  project: string | null;
  kind: McpRegistryServer['kind'];
  target: string | null;
  approval: McpRegistryServer['approval'];
  status: McpRegistryServer['status'];
  problem: string | null;
  /** Off in the project the list was read for; null for a project's own server or no project. */
  offInProject: boolean | null;
  keysMissing: string[];
  signIn: McpRegistryServer['signIn'];
  signedIn: boolean;
  cliCopies: { cli: string; profile: string; on: boolean }[];
  /** The CLI that keeps it: only that CLI's agents get it, and Geniro signs in through that CLI. */
  heldBy: McpRegistryServer['heldBy'];
  tools: number | null;
}

export function serverViewOf(
  server: McpRegistryServer,
  project: string | null,
  offInProject: boolean | null,
  profileName: (dir: string) => string,
): McpAgentServerView {
  return {
    name: server.name,
    where: server.scope,
    project,
    kind: server.kind,
    target: server.target === null ? null : maskedTarget(server.target),
    approval: server.approval,
    status: server.status,
    problem: server.detail === null ? null : maskedText(server.detail),
    offInProject,
    keysMissing: server.secretsMissing,
    signIn: server.signIn,
    signedIn: server.signedIn,
    cliCopies: server.movedFrom.map((from) => ({
      cli: from.cli,
      profile: from.profile === null ? 'default' : profileName(from.profile),
      on: from.on === true,
    })),
    heldBy: server.heldBy,
    tools: server.toolCount,
  };
}

/** A server found in a CLI's config and not moved yet, as an agent reads it. */
export interface McpAgentFoundView {
  key: string;
  name: string;
  kind: string;
  target: string;
  goesTo: string;
  blocked: string | null;
  /** The CLI that would keep it: Move lists it in Geniro and leaves it in that CLI. */
  heldBy: string | null;
  nameTaken: boolean;
  alreadyInGeniro: boolean;
  keysInCliConfig: number;
  copies: { cli: string; profile: string; scope: string; ticked: boolean }[];
}

export function foundViewsOf(list: McpDiscoveredList): {
  servers: McpAgentFoundView[];
  unreadable: { cli: string; reason: string }[];
} {
  return {
    servers: list.servers.map((server) => ({
      key: server.key,
      name: server.name,
      kind: server.kind,
      target: server.keyInDefinition
        ? `${MCP_HIDDEN_VALUE} (a key is written into it)`
        : maskedTarget(server.target),
      goesTo:
        server.destination === 'global'
          ? 'global'
          : server.destination === 'project'
            ? `project ${server.projectName ?? ''}`.trim()
            : 'a folder with no Geniro project',
      blocked: server.blocked,
      heldBy: server.heldBy,
      nameTaken: server.nameTaken,
      alreadyInGeniro: server.inGeniro !== null,
      keysInCliConfig: server.secretCount,
      copies: server.sources
        .filter((source) => !source.moved)
        .map((source) => ({
          cli: source.cli,
          profile: source.profileName ?? 'default',
          scope: source.scope,
          ticked: source.ticked,
        })),
    })),
    unreadable: list.unreadable.map((entry) => ({
      cli: entry.cli,
      reason: redactSecrets(entry.reason),
    })),
  };
}

/**
 * The input an agent's save makes, over the server's current file when it has
 * one: what the call leaves out is kept, a stored key stays stored, and no
 * value an agent sends is a key.
 */
export function saveInputOf(
  args: McpAgentSaveArgs,
  current: McpServerFile | null,
): { ok: true; input: McpServerInput } | McpAgentRefusal {
  const remote =
    args.url !== undefined ||
    (args.command === undefined && current?.kind === 'remote');
  if (args.url !== undefined && args.command !== undefined) {
    return refusal('INVALID_ARGS', 'give a command or a url, not both');
  }
  if (
    current === null &&
    args.url === undefined &&
    args.command === undefined
  ) {
    return refusal('INVALID_ARGS', 'a new server needs a command or a url');
  }
  const kind = remote ? 'remote' : 'command';
  const misplaced = misplacedFields(args, remote);
  if (misplaced.length > 0) {
    return refusal(
      'INVALID_ARGS',
      remote
        ? `a remote server takes no ${misplaced.join(', ')}: those are a command server's; a remote server's settings go in headers and its keys in secret_headers`
        : `a command server takes no ${misplaced.join(', ')}: those are a remote server's; a command server's settings go in env and its keys in secret_env`,
    );
  }
  const switched = current !== null && current.kind !== kind;
  const base = switched ? null : current;
  const command =
    args.command ?? (args.args === undefined ? undefined : current?.command);
  const lines = [
    command === undefined
      ? undefined
      : [command, ...(args.args ?? [])].join(' '),
    args.url,
  ].filter((line): line is string => line !== undefined);
  for (const line of lines) {
    if (maskedTarget(line) !== line) {
      return refusal(
        'KEY_IN_ARGUMENTS',
        'a key may not be written into the command, its arguments or the url: name it in secret_env (or secret_headers for a remote server) and the user types its value in Settings → MCP servers',
      );
    }
  }
  const [plainField, secretField] = remote
    ? (['headers', 'secret_headers'] as const)
    : (['env', 'secret_env'] as const);
  for (const [name, value] of Object.entries(
    (remote ? args.headers : args.env) ?? {},
  )) {
    if (looksSecret(name, value)) {
      return refusal(
        'KEY_IN_ARGUMENTS',
        `${name} looks like a key: name it in ${secretField} and the user types its value in Settings → MCP servers`,
      );
    }
  }
  const values = valuesOf(
    (remote ? args.headers : args.env) ??
      plainValuesOf(remote ? base?.headers : base?.env),
    (remote ? args.secretHeaders : args.secretEnv) ??
      (base === null ? [] : secretNamesOf(base)[remote ? 'headers' : 'env']),
  );
  if (typeof values === 'string') {
    return refusal(
      'INVALID_ARGS',
      `${values} is both in ${plainField} and in ${secretField}`,
    );
  }
  const auth = args.auth ?? authOf(base);
  if (args.auth === 'key' && !remote) {
    return refusal(
      'INVALID_ARGS',
      "auth key is a remote server's key in a header: a command server's keys go in secret_env, with auth none",
    );
  }
  if (
    remote &&
    auth === 'key' &&
    !Object.values(values).some((value) => value.secret)
  ) {
    return refusal(
      'INVALID_ARGS',
      'auth key needs the header that carries the key: name it in secret_headers and the user types its value in Settings → MCP servers',
    );
  }
  if (remote) {
    return {
      ok: true,
      input: {
        kind,
        url: args.url ?? base?.url,
        transport: args.transport ?? base?.transport,
        headers: values,
        auth,
        enabled: args.enabled ?? base?.enabled,
      },
    };
  }
  const env = values;
  return {
    ok: true,
    input: {
      kind,
      command: args.command ?? base?.command,
      args: args.args ?? (args.command === undefined ? base?.args : undefined),
      env,
      auth,
      enabled: args.enabled ?? base?.enabled,
    },
  };
}

type InputValues = NonNullable<McpServerInput['env']>;

/** The plain values of a stored file's env or headers; a stored key stays out. */
function plainValuesOf(
  stored: McpServerFile['env'] | undefined,
): Record<string, string> {
  return Object.fromEntries(
    Object.entries(stored ?? {}).filter(
      (entry): entry is [string, string] => typeof entry[1] === 'string',
    ),
  );
}

/** Plain values and key names as one input, or the name given as both. */
function valuesOf(
  plain: Record<string, string>,
  secret: string[],
): InputValues | string {
  const values: InputValues = {};
  for (const [name, value] of Object.entries(plain)) {
    values[name] = { value, secret: false };
  }
  for (const name of secret) {
    if (values[name] !== undefined) {
      return name;
    }
    values[name] = { value: null, secret: true };
  }
  return values;
}

/** The fields of a save that only the other kind of server has, by their wire names. */
function misplacedFields(args: McpAgentSaveArgs, remote: boolean): string[] {
  const fields: [string, unknown][] = remote
    ? [
        ['args', args.args],
        ['env', args.env],
        ['secret_env', args.secretEnv],
      ]
    : [
        ['headers', args.headers],
        ['secret_headers', args.secretHeaders],
        ['transport', args.transport],
      ];
  return fields
    .filter(([, value]) => value !== undefined)
    .map(([name]) => name);
}

function authOf(server: McpServerFile | null): McpServerInput['auth'] {
  return server === null || server.auth === 'unknown' ? 'none' : server.auth;
}

function refusal(code: string, message: string): McpAgentRefusal {
  return { ok: false, code, message };
}

/** The lines a card shows for one server file, each a label and the value it writes. */
export function fileLinesOf(
  server: McpServerFile,
): { label: string; value: string; path?: true }[] {
  const lines: { label: string; value: string; path?: true }[] = [];
  if (server.kind === 'remote') {
    lines.push({ label: 'Address', value: targetOf(server), path: true });
    if (server.transport !== undefined && server.transport !== 'auto') {
      lines.push({ label: 'Transport', value: server.transport });
    }
  } else {
    lines.push({ label: 'Runs', value: targetOf(server), path: true });
  }
  const plain = Object.entries(server.env ?? {}).filter(
    (entry): entry is [string, string] => typeof entry[1] === 'string',
  );
  if (plain.length > 0) {
    lines.push({
      label: 'Settings',
      value: plain.map(([name, value]) => `${name}=${value}`).join(' · '),
      path: true,
    });
  }
  const headers = Object.entries(server.headers ?? {}).filter(
    (entry): entry is [string, string] => typeof entry[1] === 'string',
  );
  if (headers.length > 0) {
    lines.push({
      label: 'Headers',
      value: headers.map(([name, value]) => `${name}: ${value}`).join(' · '),
      path: true,
    });
  }
  const secrets = secretNamesOf(server);
  const keys = [...secrets.env, ...secrets.headers];
  if (keys.length > 0) {
    lines.push({ label: 'Keys you enter', value: keys.join(', ') });
  }
  lines.push({ label: 'Sign-in', value: SIGN_IN_WORDS[signInOf(server)] });
  if (!server.enabled) {
    lines.push({ label: 'State', value: 'Off' });
  }
  return lines;
}

const SIGN_IN_WORDS: Readonly<Record<ReturnType<typeof signInOf>, string>> = {
  oauth: 'Sign in with the service',
  header_key: 'A key in a header',
  env_secrets: 'Keys in its environment',
  none: 'None',
  unknown: 'Found on first connection',
};
