import { spawn } from 'node:child_process';
import { join } from 'node:path';

import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { tempDir } from '../../agents/__tests__/temp-dir';
import {
  STDIO_SERVER_ENV,
  writeStdioServerScript,
} from '../__tests__/stdio-mcp-server';
import { ChildStdioTransport } from './child-stdio-transport';

const children: ReturnType<typeof spawn>[] = [];

afterEach(() => {
  for (const child of children.splice(0)) {
    child.kill();
  }
});

function spawnFixture(): ReturnType<typeof spawn> {
  const script = writeStdioServerScript(tempDir('mcp-stdio-transport-'));
  const child = spawn(process.execPath, [script], {
    env: STDIO_SERVER_ENV,
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  children.push(child);
  return child;
}

describe('ChildStdioTransport', () => {
  it("carries an SDK client's requests over the child's pipes", async () => {
    const client = new Client(
      { name: 'test', version: '1.0.0' },
      { capabilities: {} },
    );
    await client.connect(new ChildStdioTransport(spawnFixture()));

    const { tools } = await client.listTools();

    expect(tools.map((tool) => tool.name)).toEqual([
      'ping',
      'read_env',
      'read_cwd',
    ]);
    await client.close();
  });

  it('fails the connection with the spawn error when the command does not exist', async () => {
    const missing = join(tempDir('mcp-stdio-missing-'), 'no-such-server');
    const child = spawn(missing, [], { stdio: ['pipe', 'pipe', 'pipe'] });
    children.push(child);
    const client = new Client(
      { name: 'test', version: '1.0.0' },
      { capabilities: {} },
    );

    await expect(
      client.connect(new ChildStdioTransport(child)),
    ).rejects.toMatchObject({ code: 'ENOENT', path: missing });
  });

  it('reports the close of its child once the child exits, and refuses a send after it', async () => {
    const child = spawnFixture();
    const transport = new ChildStdioTransport(child);
    const onclose = vi.fn();
    transport.onclose = onclose;
    await transport.start();

    child.kill();

    await vi.waitFor(() => {
      expect(onclose).toHaveBeenCalledTimes(1);
    });
    await expect(
      transport.send({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
    ).rejects.toThrow('the server process has gone');
  });
});
