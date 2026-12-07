import { realpathSync } from 'node:fs';

import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { afterEach, describe, expect, it } from 'vitest';

import { tempDir } from '../../agents/__tests__/temp-dir';
import {
  STDIO_SERVER_ENV,
  writeStdioServerScript,
} from '../__tests__/stdio-mcp-server';
import { ChildStdioTransport } from '../utils/child-stdio-transport';
import { McpServerProcesses } from './mcp-server-processes.service';

const owners: McpServerProcesses[] = [];

afterEach(() => {
  for (const processes of owners.splice(0)) {
    processes.closeAll();
  }
});

describe('McpServerProcesses', () => {
  it('starts a command server in its folder, with the env it is given, and talks to it over its pipes', async () => {
    const folder = tempDir('mcp-command-server-');
    const script = writeStdioServerScript(folder);
    const processes = new McpServerProcesses();
    owners.push(processes);
    const child = processes.start({
      id: 'global/fixture',
      command: process.execPath,
      args: [script],
      env: { ...STDIO_SERVER_ENV, FIXTURE_TOKEN: 'tok-merged-123' },
      folder,
    });
    const client = new Client(
      { name: 'test', version: '1.0.0' },
      { capabilities: {} },
    );
    await client.connect(new ChildStdioTransport(child));

    const env = await client.callTool({ name: 'read_env', arguments: {} });
    const cwd = await client.callTool({ name: 'read_cwd', arguments: {} });

    expect(env.content).toEqual([{ type: 'text', text: 'tok-merged-123' }]);
    expect(cwd.content).toEqual([{ type: 'text', text: realpathSync(folder) }]);
    await client.close();
  });

  it('ends every server process on closeAll, and refuses to start one after', async () => {
    const folder = tempDir('mcp-command-server-');
    const script = writeStdioServerScript(folder);
    const processes = new McpServerProcesses();
    owners.push(processes);
    const server = {
      id: 'global/fixture',
      command: process.execPath,
      args: [script],
      env: STDIO_SERVER_ENV,
      folder,
    };
    const child = processes.start(server);
    const exited = new Promise((resolve) => {
      child.once('exit', resolve);
    });

    processes.closeAll();

    await exited;
    expect(() => processes.start(server)).toThrow(
      'the daemon is shutting down',
    );
  });
});
