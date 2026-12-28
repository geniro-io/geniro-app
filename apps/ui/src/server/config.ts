import { statSync } from 'node:fs';
import { homedir, hostname } from 'node:os';
import { join } from 'node:path';

import { SERVER_ENV_FILE_ENV } from '../main/server-env-file';
import { MACHINE_DEFAULT_PORT } from '../shared/machines';

export interface ServerConfig {
  port: number;
  hostName: string;
  proxyHosts: readonly string[];
}

/** `KEY=value` lines beside the user's other settings: this server's own, and the tokens its agents sign in with. */
export function serverEnvFile(env: NodeJS.ProcessEnv = process.env): string {
  return join(
    env.XDG_CONFIG_HOME?.trim() || join(homedir(), '.config'),
    'geniro',
    'server.env',
  );
}

/** Read by the service and by every `geniro` command, so the two always mean one server. */
export function loadServerEnv(): void {
  const path = serverEnvFile();
  // Set before the file is read, so a line of it cannot name another one.
  process.env[SERVER_ENV_FILE_ENV] = path;
  if (assertPrivate(path)) {
    process.loadEnvFile(path);
  }
}

/** False when there is no such file. It is the user's own, so what is wrong with it is said, never put right. */
function assertPrivate(path: string): boolean {
  const stat = statSync(path, { throwIfNoEntry: false });
  if (stat === undefined) {
    return false;
  }
  if (!stat.isFile()) {
    throw new Error(`${path} is not a file.`);
  }
  if (stat.uid !== process.getuid?.() && stat.uid !== 0) {
    throw new Error(`${path} belongs to another user, so it was not read.`);
  }
  if ((stat.mode & 0o077) !== 0) {
    throw new Error(
      `Other users of this machine can open ${path}, which holds your tokens. Close it and try again: chmod 600 '${path}'`,
    );
  }
  return true;
}

export function readServerConfig(
  env: NodeJS.ProcessEnv = process.env,
): ServerConfig {
  const port = Number(env.GENIRO_SERVER_PORT?.trim() || MACHINE_DEFAULT_PORT);
  if (!Number.isInteger(port) || port < 1 || port > 65_535) {
    throw new Error(
      `GENIRO_SERVER_PORT is not a port: ${env.GENIRO_SERVER_PORT}`,
    );
  }
  return {
    port,
    hostName: env.GENIRO_SERVER_NAME?.trim() || hostname(),
    proxyHosts: (env.GENIRO_SERVER_PROXY_HOSTS ?? '')
      .split(',')
      .map((name) => name.trim())
      .filter((name) => name !== ''),
  };
}
