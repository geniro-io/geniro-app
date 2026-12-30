import { once } from 'node:events';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { parseSshAddress } from '../../../shared/machines';
import { resolveBinary } from '../../resolve-binary';
import { AnswerLostError } from '../machine-way';
import type { Keyring } from './keyring';
import { ed25519Line } from './ssh-entry';
import { sshFailure, SshWay } from './ssh-way';

afterEach(() => {
  vi.unstubAllEnvs();
});

/** An ssh config that shares everything OpenSSH can share, and the real `ssh` printing what it made of it. */
function sharingProfile(): void {
  const dir = mkdtempSync(join(tmpdir(), 'geniro-ssh-profile-'));
  const config = join(dir, 'config');
  writeFileSync(
    config,
    `Host *
  ForwardAgent yes
  ForwardX11 yes
  ForwardX11Trusted yes
  GSSAPIDelegateCredentials yes
  LocalForward 9911 127.0.0.1:80
  RemoteForward 9922 127.0.0.1:22
  DynamicForward 1080
  Tunnel yes
  PermitLocalCommand yes
  LocalCommand touch /tmp/never
  ControlMaster auto
  ControlPersist 10m
  ControlPath /tmp/shared
Host box
  HostName box.example.net
  User ann
  ProxyJump jump.example.net
  IdentityFile /keys/box
`,
  );
  writeFileSync(
    join(dir, 'ssh'),
    `#!/bin/sh\nexec '${resolveBinary('ssh')}' -G -F '${config}' "$@"\n`,
    { mode: 0o755 },
  );
  vi.stubEnv('PATH', `${dir}:${process.env.PATH}`);
}

const noKeys: Keyring = {
  create: () => Promise.reject(new Error('no key is made here')),
  hold: () => Promise.reject(new Error('no key is used here')),
  delete: () => Promise.resolve(),
};
const usersOwn = (address: string) =>
  new SshWay({ address, access: { by: 'user-ssh' } }, noKeys);

/** The words an `ssh` first on PATH was started with, and the known hosts it was given. */
function recordingSsh(): () => { args: string[]; known: string } {
  const dir = mkdtempSync(join(tmpdir(), 'geniro-ssh-recorded-'));
  writeFileSync(
    join(dir, 'ssh'),
    `#!/bin/sh
printf '%s\\n' "$@" > '${dir}/args'
for word in "$@"; do case "$word" in UserKnownHostsFile=*) known=\${word#UserKnownHostsFile=};; esac; done
known=\${known%\\"}; known=\${known#\\"}
cat "$known" > '${dir}/known'
exit 0
`,
    { mode: 0o755 },
  );
  vi.stubEnv('PATH', `${dir}:${process.env.PATH}`);
  return () => ({
    args: readFileSync(join(dir, 'args'), 'utf8').trim().split('\n'),
    known: readFileSync(join(dir, 'known'), 'utf8').trim(),
  });
}

describe('a connection of Geniro’s own', () => {
  it('comes with a key of ours alone, to the one server it was made for, and leaves neither behind', async () => {
    const recorded = recordingSsh();
    let held = 0;
    const way = new SshWay(
      {
        address: 'ann@box:2222',
        access: {
          by: 'geniro-key',
          keyId: 'a'.repeat(16),
          hostKey: 'B'.repeat(43),
        },
      },
      {
        ...noKeys,
        hold: async (key) => {
          expect(key).toEqual({ id: 'a'.repeat(16) });
          held += 1;
          return {
            socket: '/of the daemon/a',
            end: () => {
              held -= 1;
            },
          };
        },
      },
    );

    await way.run('geniro status', { signal: new AbortController().signal });

    const { args, known } = recorded();
    expect(args.slice(0, 2)).toEqual(['-F', '/dev/null']);
    expect(args).toEqual(
      expect.arrayContaining([
        'IdentityAgent="/of the daemon/a"',
        'StrictHostKeyChecking=yes',
        'GlobalKnownHostsFile=/dev/null',
        'IdentityFile=none',
        'BatchMode=yes',
      ]),
    );
    expect(known).toBe(`geniro ${ed25519Line('B'.repeat(43))}`);
    expect(held).toBe(0);
    const file = args
      .find((word) => word.startsWith('UserKnownHostsFile='))!
      .split('"')[1]!;
    expect(existsSync(file)).toBe(false);
  });

  it('opens a terminal of the server, and lets go of the key once it had time to start', async () => {
    vi.useFakeTimers();
    let held = 0;
    const way = new SshWay(
      {
        address: 'ann@box:2222',
        access: {
          by: 'geniro-key',
          keyId: 'a'.repeat(16),
          hostKey: 'B'.repeat(43),
        },
      },
      {
        ...noKeys,
        hold: async () => {
          held += 1;
          return { socket: '/of the daemon/a', end: () => (held -= 1) };
        },
      },
    );
    try {
      const { file, args } = await way.terminal(
        'exec "$SHELL" -l',
        new AbortController().signal,
      );
      expect(file.endsWith('/ssh')).toBe(true);
      expect(args).toContain('-t');
      expect(args).not.toContain('-T');
      expect(args.slice(-3)).toEqual(['--', 'ann@box', 'exec "$SHELL" -l']);
      expect(args).toContain('ForwardAgent=no');
      // ssh takes the first it is told.
      expect(args.find((word) => word.startsWith('BatchMode='))).toBe(
        'BatchMode=no',
      );
      vi.advanceTimersByTime(60_000);
      expect(held).toBe(1);
      vi.advanceTimersByTime(30_000);
      expect(held).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('shares no agent, screen, ticket or port, whatever the user’s ssh config turns on, and keeps their route and key', async () => {
    sharingProfile();
    const { signal } = new AbortController();

    const used = (await usersOwn('box:2222').run('geniro status', { signal }))
      .trim()
      .split('\n');

    expect(used).toEqual(
      expect.arrayContaining([
        'user ann',
        'hostname box.example.net',
        'port 2222',
        'proxyjump jump.example.net',
        'identityfile /keys/box',
        'forwardagent no',
        'forwardx11 no',
        'gssapidelegatecredentials no',
        'permitlocalcommand no',
        'tunnel false',
      ]),
    );
    expect(
      used.filter((line) =>
        /^(local|remote|dynamic)forward |^control(master|persist|path) (?!false|no)/.test(
          line,
        ),
      ),
    ).toEqual([]);
  });

  it('reaches other ports of the server over the one connection, by the name a server there may listen on alone', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'geniro-ssh-ports-'));
    writeFileSync(
      join(dir, 'ssh'),
      `#!/bin/sh
forwarding=
for word in "$@"; do
  [ "$last" = -L ] && forwarding=$word
  last=$word
done
if [ -n "$forwarding" ]; then echo "$forwarding" >> '${dir}/forwarded'; exit 0; fi
echo geniro-tunnel-ready
exec cat >/dev/null
`,
      { mode: 0o755 },
    );
    vi.stubEnv('PATH', `${dir}:${process.env.PATH}`);
    const tunnel = await usersOwn('box').tunnel(
      47_617,
      () => undefined,
      new AbortController().signal,
    );
    // Nothing listens on the sockets here: what is asked of ssh is the point.
    await once(tunnel.dial(3000), 'error');
    await once(tunnel.dial(3000), 'error');
    await once(tunnel.dial(5173), 'error');
    tunnel.close();

    expect(
      readFileSync(join(dir, 'forwarded'), 'utf8')
        .trim()
        .split('\n')
        .map((line) => line.replace(/^.+\/(\w+):/, '$1:')),
    ).toEqual([
      's:127.0.0.1:47617',
      'p3000:localhost:3000',
      'p5173:localhost:5173',
    ]);
  });

  it('ends at once when its work is given up', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'geniro-ssh-slow-'));
    writeFileSync(join(dir, 'ssh'), '#!/bin/sh\nexec sleep 600\n', {
      mode: 0o755,
    });
    vi.stubEnv('PATH', `${dir}:${process.env.PATH}`);
    const work = new AbortController();

    const asked = usersOwn('box').run('geniro status', {
      signal: work.signal,
    });
    work.abort();

    await expect(asked).rejects.toThrow('aborted');
  });
});

describe('a command the user is asked to run', () => {
  it('is typed on the machine, or from this Mac through their own ssh', () => {
    const access = {
      by: 'geniro-key',
      keyId: 'a'.repeat(16),
      hostKey: 'H'.repeat(43),
    } as const;
    const keyed = new SshWay({ address: 'geniro@box:2222', access }, noKeys);
    expect(keyed.asks('Too old.', 'install').fix).toBe('install');
    expect(usersOwn('ann@box').asks('Too old.', 'install').fix).toBe(
      "ssh -t ann@box 'install'",
    );
  });
});

describe('parseSshAddress', () => {
  it('reads what a user types after ssh', () => {
    expect(parseSshAddress('box')).toEqual({ destination: 'box', port: null });
    expect(parseSshAddress(' ann@box.example.net:2222 ')).toEqual({
      destination: 'ann@box.example.net',
      port: 2222,
    });
    expect(parseSshAddress('ann@[2001:db8::7]:2222')).toEqual({
      destination: 'ann@2001:db8::7',
      port: 2222,
    });
    expect(parseSshAddress('ssh://ann@127.0.0.1:2222')).toEqual({
      destination: 'ann@127.0.0.1',
      port: 2222,
    });
  });

  it.each([
    '',
    '-oProxyCommand=touch /tmp/x',
    'ann@-oProxyCommand=x',
    'box; rm -rf /',
    'box $(id)',
    'a@b@c',
    'box:0',
    'box:99999',
    'box:22:33',
    'ann@[box]:22',
    'ann@[2001:db8::7',
  ])('refuses %j, which could be an option or a command', (address) => {
    expect(parseSshAddress(address)).toBeNull();
  });
});

describe('sshFailure', () => {
  it('names what is wrong and the command that fixes it', () => {
    const of = (code: number | null, stderr: string) => {
      const { message, fix } = sshFailure(
        { address: 'ann@box:2222', access: { by: 'user-ssh' } },
        code,
        stderr,
      );
      return { message, fix };
    };
    expect(of(127, 'bash: geniro: command not found').message).toContain(
      'not installed',
    );
    expect(
      of(1, 'Geniro is not running here. Start it: sudo systemctl start geniro')
        .fix,
    ).toBe("ssh -t -p 2222 ann@box 'sudo systemctl start geniro'");
    expect(of(255, 'Host key verification failed.').fix).toBe(
      'ssh -p 2222 ann@box',
    );
    expect(
      of(
        255,
        '@ WARNING: REMOTE HOST IDENTIFICATION HAS CHANGED! @\nHost key verification failed.',
      ),
    ).toMatchObject({ fix: null });
    expect(
      of(255, 'ann@box: Permission denied (publickey).').message,
    ).toContain('SSH key');
    expect(of(255, 'ssh: connect to host box: Operation timed out')).toEqual({
      message: 'Nothing answers at ann@box:2222.',
      fix: null,
    });
  });

  it('tells a connection that broke from one that was never made', () => {
    const lost = (stderr: string): boolean =>
      sshFailure(
        { address: 'ann@box', access: { by: 'user-ssh' } },
        255,
        stderr,
      ) instanceof AnswerLostError;
    for (const never of [
      'ssh: connect to host box port 22: Connection refused',
      'ssh: connect to host box port 22: Operation timed out',
      'ssh: Could not resolve hostname box: nodename nor servname provided',
    ]) {
      expect(lost(never)).toBe(false);
    }
    expect(lost('client_loop: send disconnect: Broken pipe')).toBe(true);
    expect(lost('Connection closed by 203.0.113.7 port 22')).toBe(true);
  });
});
