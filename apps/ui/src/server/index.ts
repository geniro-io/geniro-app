import { parseArgs } from 'node:util';

import { DaemonMigrationFailedError } from '../main/daemon-supervisor';
import type {
  AccessKeyInfo,
  AccessKeysState,
  CreatedAccessKey,
} from '../shared/access-keys';
import type { MachineServiceStatus } from '../shared/machines';
import { loadServerEnv, readServerConfig, serverEnvFile } from './config';
import { askControl, controlSocketPath } from './control';
import { readDataVersion } from './data-version';
import { serverDataDir, serverVersion } from './electron';
import { MIGRATION_EXIT_CODE, serve } from './serve';

const HELP = `geniro ${serverVersion()} — Geniro on this machine, without a window

  geniro status [--json]   whether it runs, its version and its address here
  geniro pair              a code to type on a phone or in a browser
  geniro serve             run in the foreground; the service does this
  geniro version

  geniro keys                              the access keys of programs
  geniro keys create <name> [--right run]  a new key: it reads chats, with run it starts them too
  geniro keys revoke <name or id>

  geniro login, chat, list, read, watch, send, answer, stop
                           chats from this console, here or on another machine: geniro chat --help

Settings of this server: ${serverEnvFile()}
`;

async function main(argv: readonly string[]): Promise<void> {
  const { values, positionals } = parseArgs({
    args: [...argv],
    allowPositionals: true,
    options: {
      json: { type: 'boolean', default: false },
      device: { type: 'string', default: '' },
      right: { type: 'string', default: 'read' },
      help: { type: 'boolean', short: 'h', default: false },
    },
  });
  const [command = 'help', ...words] = positionals;
  loadServerEnv();
  const socket = controlSocketPath(serverDataDir());
  if (values.help || command === 'help') {
    process.stdout.write(HELP);
    return;
  }
  switch (command) {
    case 'version':
      process.stdout.write(`${serverVersion()}\n`);
      return;
    case 'serve':
      await runService();
      return;
    case 'data-version':
      process.stdout.write(`${readDataVersion(serverDataDir())}\n`);
      return;
    case 'status': {
      const status = (await askControl(
        socket,
        'GET',
        '/status',
      )) as MachineServiceStatus;
      process.stdout.write(
        values.json ? `${JSON.stringify(status)}\n` : statusText(status),
      );
      return;
    }
    case 'pair': {
      if (values.json) {
        const label = encodeURIComponent(values.device);
        const pairing = await askControl(
          socket,
          'POST',
          `/pair?label=${label}`,
        );
        process.stdout.write(`${JSON.stringify(pairing)}\n`);
        return;
      }
      const { code } = (await askControl(socket, 'POST', '/code')) as {
        code: string;
      };
      process.stdout.write(
        `Pairing code: ${code}\nOpen this Geniro on the other device and type the code. It works for 10 minutes and for one device.\n`,
      );
      return;
    }
    case 'keys':
      await runKeys(socket, words, values);
      return;
    default:
      throw new Error(`unknown command: ${command}\n\n${HELP}`);
  }
}

async function runKeys(
  socket: string,
  [action, name, ...more]: string[],
  { json, right }: { json: boolean; right: string },
): Promise<void> {
  const list = async (): Promise<AccessKeyInfo[]> =>
    ((await askControl(socket, 'GET', '/keys')) as AccessKeysState).keys;
  if (action === undefined) {
    const keys = await list();
    process.stdout.write(
      json
        ? `${JSON.stringify(keys)}\n`
        : keys.map(keyLine).join('') || 'There are no access keys.\n',
    );
    return;
  }
  if (name === undefined || more.length > 0) {
    throw new Error(
      `geniro keys ${action} needs one name, in quotes if it has spaces`,
    );
  }
  switch (action) {
    case 'create': {
      const asked = new URLSearchParams({ name, right });
      const { secret } = (await askControl(
        socket,
        'POST',
        `/keys?${asked}`,
      )) as CreatedAccessKey;
      process.stderr.write('This key is shown once. Keep it:\n');
      process.stdout.write(`${secret}\n`);
      return;
    }
    case 'revoke': {
      const matching = (await list()).filter(
        (key) => key.id === name || key.name === name,
      );
      const [key] = matching;
      if (key === undefined || matching.length > 1) {
        throw new Error(
          key === undefined
            ? `There is no access key ${name}.`
            : `Several keys are called ${name}. Name one by its id:\n${matching.map(keyLine).join('')}`,
        );
      }
      await askControl(socket, 'POST', `/keys/revoke?id=${key.id}`);
      process.stdout.write(`Revoked: ${key.name}\n`);
      return;
    }
    default:
      throw new Error(`unknown command: keys ${action}\n\n${HELP}`);
  }
}

function keyLine({ id, name, right, lastUsedAt }: AccessKeyInfo): string {
  return `${id}  ${right.padEnd(4)}  ${name}  (${lastUsedAt === null ? 'never used' : `used ${lastUsedAt}`})\n`;
}

function statusText(status: MachineServiceStatus): string {
  const lines = [
    status.problem === null ? 'Geniro is running.' : status.problem,
    `Version: ${status.identity?.version ?? serverVersion()}`,
    `Address on this machine: http://127.0.0.1:${status.port}`,
    ...status.proxyHosts.map((name) => `Through your proxy: ${name}`),
  ];
  return `${lines.join('\n')}\n`;
}

async function runService(): Promise<void> {
  const running = await serve(readServerConfig());
  process.stdout.write('Geniro is running.\n');
  await new Promise<void>((resolve) => {
    process.once('SIGTERM', resolve);
    process.once('SIGINT', resolve);
  });
  await running.stop();
  process.exit(0);
}

main(process.argv.slice(2)).catch((error: unknown) => {
  process.stderr.write(
    `${error instanceof Error ? error.message : String(error)}\n`,
  );
  process.exit(
    error instanceof DaemonMigrationFailedError ? MIGRATION_EXIT_CODE : 1,
  );
});
