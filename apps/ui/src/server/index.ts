import { parseArgs } from 'node:util';

import { DaemonMigrationFailedError } from '../main/daemon-supervisor';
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

Settings of this server: ${serverEnvFile()}
`;

async function main(argv: readonly string[]): Promise<void> {
  const { values, positionals } = parseArgs({
    args: [...argv],
    allowPositionals: true,
    options: {
      json: { type: 'boolean', default: false },
      device: { type: 'string', default: '' },
      help: { type: 'boolean', short: 'h', default: false },
    },
  });
  const [command = 'help'] = positionals;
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
    default:
      throw new Error(`unknown command: ${command}\n\n${HELP}`);
  }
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
