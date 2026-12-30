import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { ProcessRegistry } from '../../agents/services/process-registry';
import { SlackCliService } from './slack-cli.service';

let root: string;
let served: Buffer;
let server: Server;

beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), 'geniro-slack-cli-'));
  mkdirSync(join(root, 'made', 'bin'), { recursive: true });
  execFileSync('/bin/cp', [
    join(__dirname, '../__tests__/fake-slack-cli.sh'),
    join(root, 'made/bin/slack'),
  ]);
  execFileSync('/bin/chmod', ['755', join(root, 'made/bin/slack')]);
  execFileSync('/usr/bin/tar', [
    '-czf',
    join(root, 'slack.tar.gz'),
    '-C',
    join(root, 'made'),
    'bin',
  ]);
  served = readFileSync(join(root, 'slack.tar.gz'));
  server = createServer((_request, response) => response.end(served));
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', resolve);
  });
});

afterEach(() => {
  server.close();
});

function cliOf(published: Buffer): SlackCliService {
  return new SlackCliService(
    {
      archive: {
        url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/slack.tar.gz`,
        bytes: published.length,
        sha256: createHash('sha256').update(published).digest('hex'),
      },
    },
    join(root, 'slack-cli'),
    new ProcessRegistry(),
  );
}

describe('fetching Slack’s tool', () => {
  it('unpacks and runs the archive that was published', async () => {
    const cli = cliOf(served);
    await cli.prepare(new AbortController().signal);
    await expect(cli.ticket(new AbortController().signal)).resolves.toMatch(
      /^ISQW/,
    );
    await cli.remove();
    expect(existsSync(join(root, 'slack-cli'))).toBe(false);
  });

  it.each([
    ['another one of the same size', (one: Buffer) => Buffer.alloc(one.length)],
    [
      'a longer one that begins the same',
      (one: Buffer) => Buffer.concat([one, Buffer.from('more')]),
    ],
  ])('never writes or runs %s', async (_what, change) => {
    const cli = cliOf(served);
    served = change(served);
    await expect(cli.prepare(new AbortController().signal)).rejects.toThrow(
      'not the tool Slack published',
    );
    expect(existsSync(join(root, 'slack-cli'))).toBe(false);
  });
});
