import { describe, expect, it } from 'vitest';

import { addressesIn } from './known-addresses';
import { ed25519Line } from './ssh-entry';

const SERVER = 'S'.repeat(43);
const ours = ed25519Line(SERVER);
const other = ed25519Line('T'.repeat(43));

describe('addressesIn', () => {
  it('finds every address this very key was met at, and no other line’s', () => {
    expect(
      addressesIn(
        [
          `box.example.net,203.0.113.7 ${ours} a comment`,
          `[203.0.113.7]:2222 ${ours}`,
          `box.example.net ${ours}`,
          `elsewhere.example.net ${other}`,
          `|1|aGFzaA==|aGFzaA== ${ours}`,
          `@revoked revoked.example.net ${ours}`,
          `*.example.net,-oProxyCommand=x ${ours}`,
          `# comment.example.net ${ours}`,
          '',
        ].join('\n'),
        SERVER,
      ),
    ).toEqual([
      { host: 'box.example.net', port: 22 },
      { host: '203.0.113.7', port: 22 },
      { host: '203.0.113.7', port: 2222 },
    ]);
  });
});
