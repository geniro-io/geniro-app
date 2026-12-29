import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { parseSshAddress } from '../../../shared/machines';
import { resolveBinary } from '../../resolve-binary';
import type { Keyring } from './keyring';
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
  load: () => Promise.reject(new Error('no key is used here')),
  delete: () => Promise.resolve(),
};
const usersOwn = (address: string) =>
  new SshWay({ address, access: { by: 'user-ssh' } }, noKeys);

/** The words an `ssh` first on PATH was started with, and whether the agent it was pointed at answered. */
function recordingSsh(): () => { args: string[]; agent: string } {
  const dir = mkdtempSync(join(tmpdir(), 'geniro-ssh-recorded-'));
  writeFileSync(
    join(dir, 'ssh'),
    `#!/bin/sh
printf '%s\\n' "$@" > '${dir}/args'
for word in "$@"; do case "$word" in IdentityAgent=*) socket=\${word#IdentityAgent=};; esac; done
socket=\${socket%\\"}; socket=\${socket#\\"}
SSH_AUTH_SOCK="$socket" ssh-add -l > '${dir}/agent' 2>&1
exit 0
`,
    { mode: 0o755 },
  );
  vi.stubEnv('PATH', `${dir}:${process.env.PATH}`);
  return () => ({
    args: readFileSync(join(dir, 'args'), 'utf8').trim().split('\n'),
    agent: readFileSync(join(dir, 'agent'), 'utf8').trim(),
  });
}

describe('a connection of Geniro’s own', () => {
  it('comes with a key of ours into a running agent, to the one server it was made for, and leaves neither behind', async () => {
    const recorded = recordingSsh();
    const sockets: string[] = [];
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
        load: async (socket, key) => {
          expect(key).toEqual({ id: 'a'.repeat(16) });
          sockets.push(socket);
        },
      },
    );

    await way.run('geniro status', { signal: new AbortController().signal });

    const { args, agent } = recorded();
    expect(args.slice(0, 2)).toEqual(['-F', '/dev/null']);
    expect(args).toEqual(
      expect.arrayContaining([
        'StrictHostKeyChecking=yes',
        'GlobalKnownHostsFile=/dev/null',
        'IdentityFile=none',
        'BatchMode=yes',
      ]),
    );
    // The agent answered while ssh ran; it holds nothing, since no key was really loaded.
    expect(agent).toBe('The agent has no identities.');
    expect(sockets).toHaveLength(1);
    expect(existsSync(dirname(sockets[0]!))).toBe(false);
    await vi.waitFor(() =>
      expect(
        execFileSync('/bin/ps', ['-axo', 'command'], { encoding: 'utf8' }),
      ).not.toContain(sockets[0]),
    );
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
  it('sets the name for commits for the user the agents work as, whoever installed Geniro there', () => {
    const access = {
      by: 'geniro-key',
      keyId: 'a'.repeat(16),
      hostKey: 'H'.repeat(43),
    } as const;
    const keyed = new SshWay({ address: 'geniro@box:2222', access }, noKeys);
    const set = 'git config --global user.name "Ann"';
    expect(keyed.asks('No name.', set, { ownUser: true }).fix).toBe(
      `sudo -Hu geniro bash -c '${set}'`,
    );
    expect(keyed.asks('Too old.', 'install').fix).toBe('install');
    expect(usersOwn('ann@box').asks('No name.', set).fix).toBe(
      `ssh -t ann@box '${set}'`,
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
});
