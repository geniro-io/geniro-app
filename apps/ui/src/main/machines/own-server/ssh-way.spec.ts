import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { parseSshAddress } from '../../../shared/machines';
import { resolveBinary } from '../../resolve-binary';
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

describe('a connection of Geniro’s own', () => {
  it('shares no agent, screen, ticket or port, whatever the user’s ssh config turns on, and keeps their route and key', async () => {
    sharingProfile();
    const { signal } = new AbortController();

    const used = (await new SshWay('box:2222').run('geniro status', { signal }))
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

    const asked = new SshWay('box').run('geniro status', {
      signal: work.signal,
    });
    work.abort();

    await expect(asked).rejects.toThrow('aborted');
  });
});

describe('parseSshAddress', () => {
  it('reads what a user types after ssh', () => {
    expect(parseSshAddress('box')).toEqual({ destination: 'box', port: null });
    expect(parseSshAddress(' ann@box.example.net:2222 ')).toEqual({
      destination: 'ann@box.example.net',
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
  ])('refuses %j, which could be an option or a command', (address) => {
    expect(parseSshAddress(address)).toBeNull();
  });
});

describe('sshFailure', () => {
  it('names what is wrong and the command that fixes it', () => {
    const of = (code: number | null, stderr: string) => {
      const { message, fix } = sshFailure('ann@box:2222', code, stderr);
      return { message, fix };
    };
    expect(of(127, 'bash: geniro: command not found').message).toContain(
      'not installed',
    );
    expect(
      of(1, 'Geniro is not running here. Start it: sudo systemctl start geniro')
        .fix,
    ).toBe('ssh -t -p 2222 ann@box sudo systemctl start geniro');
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
