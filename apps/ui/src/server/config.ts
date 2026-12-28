import { existsSync } from 'node:fs';
import { homedir, hostname } from 'node:os';
import { join } from 'node:path';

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
  if (existsSync(path)) {
    process.loadEnvFile(path);
  }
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
