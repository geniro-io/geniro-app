import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { tempDir } from '../../agents/__tests__/temp-dir';
import { McpServerListsStore } from './mcp-server-lists.store';

const ID = 'global/linear';
const TOOLS = [{ name: 'echo', inputSchema: { type: 'object' } }];

function fileIn(): string {
  return join(tempDir('mcp-lists-store-'), 'mcp-server-lists.json');
}

describe('McpServerListsStore', () => {
  it('reads back after a restart what a server listed under the same file', async () => {
    const file = fileIn();
    const before = new McpServerListsStore(file);
    before.remember(ID, 'hash-1', 'tools', TOOLS);
    before.remember(ID, 'hash-1', 'prompts', { prompts: [{ name: 'brief' }] });
    await before.flushed();

    const after = new McpServerListsStore(file);

    expect(after.known(ID, 'hash-1', 'tools')).toEqual(TOOLS);
    expect(after.known(ID, 'hash-1', 'prompts')).toEqual({
      prompts: [{ name: 'brief' }],
    });
    expect(after.known(ID, 'hash-1', 'resources')).toBeNull();
  });

  it('drops the lists of a server whose file changed, on disk too', async () => {
    const file = fileIn();
    const store = new McpServerListsStore(file);
    store.remember(ID, 'hash-1', 'tools', TOOLS);

    expect(store.known(ID, 'hash-2', 'tools')).toBeNull();
    await store.flushed();
    expect(
      new McpServerListsStore(file).known(ID, 'hash-1', 'tools'),
    ).toBeNull();
  });

  it('drops a forgotten server from the file', async () => {
    const file = fileIn();
    const store = new McpServerListsStore(file);
    store.remember(ID, 'hash-1', 'tools', TOOLS);
    store.remember('global/notion', 'hash-9', 'tools', TOOLS);
    store.forget(ID);
    await store.flushed();

    const servers = (
      JSON.parse(readFileSync(file, 'utf8')) as { servers: object }
    ).servers;
    expect(Object.keys(servers)).toEqual(['global/notion']);
  });

  it('starts empty from a file that does not parse, and keeps only lists of the right shape', () => {
    const broken = fileIn();
    writeFileSync(broken, '{not json');
    expect(new McpServerListsStore(broken).known(ID, 'h', 'tools')).toBeNull();

    const odd = fileIn();
    writeFileSync(
      odd,
      JSON.stringify({
        version: 1,
        servers: {
          [ID]: {
            definition: 'h',
            lists: { tools: [{ title: 'no name' }], prompts: { prompts: [] } },
          },
        },
      }),
    );
    const store = new McpServerListsStore(odd);
    expect(store.known(ID, 'h', 'tools')).toBeNull();
    expect(store.known(ID, 'h', 'prompts')).toEqual({ prompts: [] });
  });

  it('keeps no next-page cursor: a page saved with one reads back without it, after a restart too', async () => {
    const file = fileIn();
    const store = new McpServerListsStore(file);
    store.remember(ID, 'hash-1', 'prompts', {
      prompts: [{ name: 'a' }],
      nextCursor: 'page-2',
    });
    expect(store.known(ID, 'hash-1', 'prompts')).toEqual({
      prompts: [{ name: 'a' }],
    });
    await store.flushed();

    expect(
      new McpServerListsStore(file).known(ID, 'hash-1', 'prompts'),
    ).toEqual({ prompts: [{ name: 'a' }] });
  });

  it('drops the cursor a file written before that fix holds', () => {
    const file = fileIn();
    writeFileSync(
      file,
      JSON.stringify({
        version: 1,
        servers: {
          [ID]: {
            definition: 'hash-1',
            lists: {
              prompts: { prompts: [{ name: 'a' }], nextCursor: 'page-2' },
            },
          },
        },
      }),
    );
    expect(
      new McpServerListsStore(file).known(ID, 'hash-1', 'prompts'),
    ).toEqual({ prompts: [{ name: 'a' }] });
  });
});
