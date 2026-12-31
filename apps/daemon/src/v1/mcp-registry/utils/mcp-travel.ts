import { BlockList, isIP } from 'node:net';
import { homedir } from 'node:os';
import { basename } from 'node:path';

import { z } from 'zod';

import { idSchema } from '../../machines/utils/given-rows';
import {
  type McpSecretBundle,
  type McpServerFile,
  McpServerFileSchema,
} from '../mcp-registry.types';
import { fillEnvReferences } from './env-references';

const ValuesSchema = z.record(z.string(), z.string());

/** A registry server as it goes to another machine: its file, its keys, and of a sign-in only what is good for a while. */
export const TravellingServerSchema = z.object({
  project: idSchema
    .nullable()
    .describe('Whose chats have it; null for every project'),
  mark: z.string().max(100),
  file: McpServerFileSchema,
  env: ValuesSchema,
  headers: ValuesSchema,
  token: z
    .object({
      accessToken: z.string(),
      expiresAt: z.number().optional(),
      resource: z.string(),
    })
    .nullable(),
});
export type TravellingServer = z.infer<typeof TravellingServerSchema>;

export type Packed = Pick<TravellingServer, 'file' | 'env' | 'headers'>;

/** Programs a server is started with that any machine has under the same name. */
const RUNNERS =
  /^(?:npx|npm|pnpm|pnpx|yarn|bunx?|node|deno|uvx?|pipx|python[\d.]*|docker|podman|go|java|ruby|bash|sh)$/;
const MAC_PATH =
  /(?:^|[\s"'=:,(])(?:file:\/\/)?(?:~\/|\/(?:Users|Applications|Volumes|Library|opt\/homebrew)\/)/;

const OWN_ADDRESSES = new BlockList();
for (const [net, bits] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.168.0.0', 16],
] as const) {
  OWN_ADDRESSES.addSubnet(net, bits, 'ipv4');
}
OWN_ADDRESSES.addAddress('::1', 'ipv6');
OWN_ADDRESSES.addSubnet('fc00::', 7, 'ipv6');
OWN_ADDRESSES.addSubnet('fe80::', 10, 'ipv6');

/**
 * `server` as another machine can run it, or why it works on this Mac alone.
 * What it takes from this Mac's environment is filled in here and travels as a
 * key.
 */
export function packed(
  server: McpServerFile,
  bundle: McpSecretBundle | null,
  environment: Readonly<Record<string, string | undefined>>,
): Packed | { stays: string } {
  const { movedFrom: _movedFrom, ...file } = server;
  if (file.kind === 'remote') {
    const host = hostOf(file.url ?? '');
    if (isOwnAddress(host)) {
      return { stays: `answers at ${host}, an address of this Mac’s own` };
    }
    if (isIP(host) === 0 && !provesItsName(file.url ?? '')) {
      return {
        stays: `answers at ${host} without https, and on a server that name may lead to another one`,
      };
    }
  } else {
    const command = commandElsewhere(file.command ?? '');
    if (command === null) {
      return { stays: 'runs a program that is on this Mac' };
    }
    if ((file.args ?? []).some(namesThisMac)) {
      return { stays: 'works with files of this Mac' };
    }
    file.command = command;
  }
  const env = valuesElsewhere(file.env, bundle?.secrets?.env, environment);
  const headers = valuesElsewhere(
    file.headers,
    bundle?.secrets?.headers,
    environment,
  );
  const unset = [...env.unset, ...headers.unset];
  if (unset.length > 0) {
    return { stays: `needs ${unset.join(', ')}, not set on this Mac` };
  }
  if (
    [...Object.values(env.plain), ...Object.values(env.keys)].some(namesThisMac)
  ) {
    return { stays: 'works with files of this Mac' };
  }
  return {
    file: {
      ...file,
      ...(file.env === undefined ? {} : { env: marked(env) }),
      ...(file.headers === undefined ? {} : { headers: marked(headers) }),
    },
    env: env.keys,
    headers: headers.keys,
  };
}

/** `server` as it stands in the list of a project that switched it off. */
export function switchedOff({
  env: _env,
  headers: _headers,
  oauth: _oauth,
  ...server
}: McpServerFile): McpServerFile {
  return { ...server, auth: 'none', enabled: false };
}

interface Values {
  plain: Record<string, string>;
  keys: Record<string, string>;
  unset: string[];
}

function valuesElsewhere(
  values: McpServerFile['env'],
  secrets: Record<string, string> | undefined,
  environment: Readonly<Record<string, string | undefined>>,
): Values {
  const out: Values = { plain: {}, keys: {}, unset: [] };
  for (const [name, value] of Object.entries(values ?? {})) {
    if (typeof value === 'string') {
      const filled = fillEnvReferences(value, environment);
      out.unset.push(...filled.unset);
      (filled.used.length > 0 ? out.keys : out.plain)[name] = filled.value;
    } else if (secrets?.[name] !== undefined) {
      out.keys[name] = secrets[name];
    } else {
      out.unset.push(name);
    }
  }
  return out;
}

function marked({ plain, keys }: Values): NonNullable<McpServerFile['env']> {
  return {
    ...plain,
    ...Object.fromEntries(
      Object.keys(keys).map((name) => [name, { secret: true as const }]),
    ),
  };
}

function commandElsewhere(command: string): string | null {
  if (!command.includes('/')) {
    return command;
  }
  const name = basename(command);
  if (RUNNERS.test(name)) {
    return name;
  }
  return /^\/(?:usr\/)?bin\//.test(command) ? command : null;
}

function namesThisMac(value: string): boolean {
  return value.includes(homedir()) || MAC_PATH.test(value);
}

/** A certificate says who answers by a name; without one another network may give the name to anybody. */
function provesItsName(url: string): boolean {
  return URL.parse(url)?.protocol === 'https:';
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^\[|\]$/g, '');
  } catch {
    return '';
  }
}

function isOwnAddress(host: string): boolean {
  const kind = isIP(host);
  return kind === 0
    ? host === 'localhost' ||
        /\.(?:localhost|local|internal|lan|home\.arpa)$/.test(host)
    : OWN_ADDRESSES.check(host, kind === 6 ? 'ipv6' : 'ipv4');
}
