import { spawn } from 'node:child_process';
import { userInfo } from 'node:os';
import { parseArgs } from 'node:util';

import { DaemonMigrationFailedError } from '../main/daemon-supervisor';
import type {
  ConversationLaunch,
  ServerUnendedSignIn,
} from '../main/machines/machine-answers';
import { terminalEnv } from '../main/terminal-env';
import type {
  AccessKeyInfo,
  AccessKeysState,
  CreatedAccessKey,
} from '../shared/access-keys';
import type { MachineServiceStatus } from '../shared/machines';
import type { ServerUpdate } from '../shared/server-update';
import { loadServerEnv, readServerConfig, serverEnvFile } from './config';
import { MAC_KEY_ENV } from './connect/authorized-keys';
import {
  type IssuedLine,
  type KnownMac,
  LINE_MINUTES,
  type RemovedMac,
  type SignInsLeft,
} from './connect/joining';
import { askControl, controlSocketPath } from './control';
import { readDataVersion } from './data-version';
import { serverDataDir, serverVersion } from './electron';
import { MIGRATION_EXIT_CODE, serve } from './serve';
import type { GivenWay } from './updates';

/** The way in is tried before the line is given out: two sign-ins over SSH. */
const CONNECT_TIMEOUT_MS = 90_000;
const MAX_HANDED_IN_CHARS = 2_000;
/** A vendor is told that a sign-in ended, and one that is renewing now is waited for. */
const ERASE_TIMEOUT_MS = 45_000;
/** The root service takes what it is asked, or is off. */
const UPDATE_TIMEOUT_MS = 20_000;
/** An agent works here. TWIN: `make_way` in `scripts/server/install.sh`. */
const BUSY_EXIT_CODE = 75;
/** As `geniro devices` and Geniro on the Mac write it. */
const MAC_ID = /^(?:[0-9a-f]{16}|[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/;

const HELP = `geniro ${serverVersion()} — Geniro on this machine, without a window

  geniro connect           a line to paste into Geniro on your Mac: Settings, Machines, Add machine
                           --address <host[:port]> when the Mac reaches this machine by another one
  geniro devices           the Macs it lets in; geniro devices remove <name or id> shuts one out
                           geniro devices done <sign-in> takes off the list one its vendor did not end
  geniro status [--json]   whether it runs, its version and its address here
  geniro update <version>  bring that newer version in; Geniro on your Mac asks for its own by itself
  geniro continue <chat>   go on with a chat of this machine in the agent's own app, here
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
      access: { type: 'string', default: '' },
      address: { type: 'string', default: '' },
      right: { type: 'string', default: 'read' },
      member: { type: 'string' },
      session: { type: 'string' },
      'at-once': { type: 'boolean', default: false },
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
        const cameBy = process.env[MAC_KEY_ENV];
        const asked = new URLSearchParams({
          label: values.device,
          ...(values.access === '' ? {} : { access: values.access }),
          ...(cameBy === undefined ? {} : { key: cameBy }),
        });
        const pairing = await askControl(socket, 'POST', `/pair?${asked}`);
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
    case 'update':
      await update(socket, words[0] ?? '', values);
      return;
    case 'give-way': {
      const { state } = (await askControl(
        socket,
        'POST',
        `/give-way?${new URLSearchParams({ id: words[0] ?? '' })}`,
        UPDATE_TIMEOUT_MS,
      )) as GivenWay;
      process.exitCode = state === 'busy' ? BUSY_EXIT_CODE : 0;
      return;
    }
    case 'continue':
      process.exitCode = await continueChat(socket, words[0] ?? '', values);
      return;
    case 'connect':
      await printLine(socket, values);
      return;
    case 'accept': {
      const given = new URLSearchParams({
        line: words[0] ?? '',
        given: await firstLineOfInput(),
      });
      const taken = await askControl(socket, 'POST', `/accept?${given}`);
      process.stdout.write(`${JSON.stringify(taken)}\n`);
      return;
    }
    case 'devices':
      await runDevices(socket, words, values.json);
      return;
    case 'keys':
      await runKeys(socket, words, values);
      return;
    default:
      throw new Error(`unknown command: ${command}\n\n${HELP}`);
  }
}

const UPDATE_WORDS: Record<ServerUpdate['state'], string> = {
  running: 'Updating. See how it goes: sudo journalctl -fu geniro-update',
  busy: 'An agent works now. Try later, or cut it off: --at-once',
  failed: 'It could not be updated.',
  current: 'It runs this version or a newer one already.',
  off: 'Updates are turned off here. Turn them on: sudo systemctl enable --now geniro-update.path',
};

async function update(
  socket: string,
  version: string,
  options: { json: boolean; 'at-once': boolean },
): Promise<void> {
  const asked = new URLSearchParams({
    version: version.replace(/^v/, ''),
    ...(options['at-once'] ? { 'at-once': '' } : {}),
    // A person at the terminal means it; the Mac asks for the same one over and over.
    ...(options.json ? {} : { again: '' }),
  });
  const answer = (await askControl(
    socket,
    'POST',
    `/update?${asked}`,
    UPDATE_TIMEOUT_MS,
  )) as ServerUpdate;
  process.stdout.write(
    options.json
      ? `${JSON.stringify(answer)}\n`
      : `${UPDATE_WORDS[answer.state]}${answer.problem === null ? '' : ` ${answer.problem}`}\n`,
  );
}

/** The agent's own app in this terminal, until it ends; its exit code. TWIN: `continueArgs` in `apps/daemon/src/v1/handoff/services/handoff.service.ts`. */
async function continueChat(
  socket: string,
  runId: string,
  { member, session }: { member?: string; session?: string },
): Promise<number> {
  if (runId === '') {
    throw new Error('geniro continue needs the id of a chat: geniro list');
  }
  const asked = new URLSearchParams({
    run: runId,
    ...(member === undefined ? {} : { member }),
    ...(session === undefined ? {} : { session }),
  });
  const { command, args, cwd, env, unavailableReason } = (await askControl(
    socket,
    'GET',
    `/launch?${asked}`,
  )) as ConversationLaunch;
  if (command === null || cwd === null) {
    throw new Error(unavailableReason ?? 'This chat cannot be continued here.');
  }
  // What the keys of this terminal ask to stop is the app, which hears them itself.
  process.on('SIGINT', () => undefined);
  return await new Promise((resolve, reject) => {
    spawn(command, args, {
      cwd,
      env: { ...terminalEnv(process.env), ...env },
      stdio: 'inherit',
    })
      .on('error', reject)
      .on('exit', (code) => resolve(code ?? 1));
  });
}

async function printLine(
  socket: string,
  { address, json }: { address: string; json: boolean },
): Promise<void> {
  const asked = new URLSearchParams({
    session: process.env.SSH_CONNECTION ?? '',
    address,
  });
  const issued = (await askControl(
    socket,
    'POST',
    `/connect?${asked}`,
    CONNECT_TIMEOUT_MS,
  )) as IssuedLine;
  process.stdout.write(
    json
      ? `${JSON.stringify(issued)}\n`
      : `Geniro ${serverVersion()} is running on ${readServerConfig().hostName}.

On your Mac open Geniro, Settings, Machines, Add machine and paste this line:

  ${issued.line}

It works once, for ${LINE_MINUTES} minutes. Whoever pastes it first gets this machine, so keep it to yourself.
A new line: geniro connect
`,
  );
}

/** What the Mac hands in is one line; whoever sends more is not one. */
async function firstLineOfInput(): Promise<string> {
  let text = '';
  for await (const chunk of process.stdin.setEncoding('utf8')) {
    text += String(chunk);
    if (text.includes('\n') || text.length > MAX_HANDED_IN_CHARS) {
      break;
    }
  }
  return text.split('\n')[0]?.slice(0, MAX_HANDED_IN_CHARS) ?? '';
}

async function runDevices(
  socket: string,
  [action, name, ...more]: string[],
  json: boolean,
): Promise<void> {
  if (action === 'done' && name !== undefined && more.length === 0) {
    await askControl(socket, 'POST', `/sign-ins/done?id=${name}`);
    return;
  }
  const macs = (await askControl(socket, 'GET', '/macs')) as KnownMac[];
  if (action === undefined) {
    if (json) {
      process.stdout.write(`${JSON.stringify(macs)}\n`);
      return;
    }
    process.stdout.write(
      `${macs.map(macLine).join('') || 'No Mac is let in. Add one: geniro connect\n'}${await unendedText(socket)}`,
    );
    return;
  }
  if (action !== 'remove' || name === undefined || more.length > 0) {
    throw new Error(
      'geniro devices remove needs one name or id, in quotes if it has spaces',
    );
  }
  const matching = macs.filter(
    ({ keyId, label }) => keyId === name || label === name,
  );
  const [mac] = matching;
  if (matching.length > 1) {
    throw new Error(
      `Several are called ${name}. Name one by its id:\n${matching.map(macLine).join('')}`,
    );
  }
  // One taken out already may have left sign-ins that could not be erased then.
  const id = mac?.keyId ?? (MAC_ID.test(name) ? name : null);
  if (id === null) {
    throw new Error(`No Mac called ${name} is let in.`);
  }
  const removed = (await askControl(
    socket,
    'POST',
    `/macs/remove?id=${id}`,
    ERASE_TIMEOUT_MS,
  )) as RemovedMac;
  if (json) {
    process.stdout.write(`${JSON.stringify(removed)}\n`);
    return;
  }
  const { was, signIns } = removed;
  process.stdout.write(
    `${
      was
        ? `Shut out: ${mac?.label ?? id}
It cannot come in again, and what it had open in Geniro is signed out.
A connection over SSH it holds now goes on until it ends. A Mac let in here
may run commands as ${userInfo().username}, so one you do not trust may have
left another way in: look through ~/.ssh/authorized_keys.
`
        : `${id} is let in no more.\n`
    }${signInsText(signIns, id)}${
      signIns.unconfirmed.length === 0
        ? ''
        : await unendedText(socket, signIns.unconfirmed)
    }`,
  );
}

/** The sign-ins erased here whose vendor did not confirm the end, or those of them named. */
async function unendedText(
  socket: string,
  only?: readonly string[],
): Promise<string> {
  const recorded = await askControl(socket, 'GET', '/sign-ins').catch(
    () => null,
  );
  if (recorded === null) {
    return only === undefined
      ? ''
      : `Not confirmed as ended: ${only.join(', ')}. geniro devices lists them once Geniro runs.\n`;
  }
  return (recorded as ServerUnendedSignIn[])
    .filter(({ id }) => only === undefined || only.includes(id))
    .map(
      ({ id, account, vendor, endUrl, endWhere }) =>
        `${account} was erased from this server. ${vendor} did not confirm that the sign-in ended.
End it ${endUrl === null ? endWhere : `at ${endUrl}`}, then: geniro devices done ${id}
`,
    )
    .join('');
}

/** What the owner has to know of the sign-ins that did not go, and what to do. */
function signInsText(
  { left, unreturned, othersRemain, problem }: SignInsLeft,
  id: string,
): string {
  const kept = [
    ...(othersRemain
      ? ['The sign-ins stay on this server, since another Mac uses it.']
      : []),
    ...(problem === null
      ? []
      : [`The sign-ins its Mac gave may still be here: ${problem}`]),
    ...(left.length === 0
      ? []
      : [`Not erased here, so agents still work by it: ${left.join(', ')}.`]),
  ];
  return [
    ...(unreturned.length === 0
      ? []
      : [
          `Chats here wrote what this Mac has not got: ${unreturned.join(', ')}. It is kept here, and goes to the Mac once it is let in again.`,
        ]),
    ...kept,
    ...(problem === null && left.length === 0
      ? []
      : [`Try again: geniro devices remove ${id}`]),
  ]
    .map((line) => `${line}\n`)
    .join('');
}

function macLine({ keyId, label, lastSeenAt }: KnownMac): string {
  return `${keyId}  ${label}  (${lastSeenAt === null ? 'not seen yet' : `last seen ${lastSeenAt}`})\n`;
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
