import { describe, expect, it } from 'vitest';

import { parseSshAddress } from '../../shared/machines';
import { sshFailure } from './ssh';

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
