import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { type AddressInfo, createServer, type Socket } from 'node:net';

/**
 * What a connection of ours never carries, whatever the user's ssh config turns
 * on for the ones they open. The address, the key and the route stay theirs.
 */
const SSH_OPTIONS = [
  // A question of ssh's own would be asked anew for every connection.
  'BatchMode=yes',
  'ConnectTimeout=10',
  'ForwardAgent=no',
  'ForwardX11=no',
  'ForwardX11Trusted=no',
  'GSSAPIDelegateCredentials=no',
  'ClearAllForwardings=yes',
  'Tunnel=no',
  'PermitLocalCommand=no',
  'RemoteCommand=none',
];

export interface SshDoor {
  url: string;
  /** What `ssh` said of the newest connection, when it said anything. */
  said: () => string;
  close: () => void;
}

/** A port of this machine, open while the command runs, whose every connection goes to `port` of `destination`'s own loopback. */
export async function openSshDoor(
  destination: string,
  port: number,
  ssh = 'ssh',
): Promise<SshDoor> {
  const open = new Set<Socket>();
  let said = '';
  const server = createServer((socket) => {
    said = '';
    open.add(socket);
    const child = spawn(
      ssh,
      [
        ...SSH_OPTIONS.flatMap((option) => ['-o', option]),
        '-W',
        `127.0.0.1:${port}`,
        '--',
        destination,
      ],
      { stdio: 'pipe' },
    );
    child.stderr.setEncoding('utf8').on('data', (text: string) => {
      said = `${said}${text}`.slice(-2_000);
    });
    child.on('error', (error) => {
      said = error.message;
      socket.destroy();
    });
    child.on('close', () => socket.end());
    child.stdin.on('error', () => undefined);
    socket.on('error', () => undefined);
    socket.on('close', () => {
      open.delete(socket);
      child.kill();
    });
    socket.pipe(child.stdin);
    child.stdout.pipe(socket);
  }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    said: () => said.trim(),
    close: () => {
      server.close();
      for (const socket of open) {
        socket.destroy();
      }
    },
  };
}
