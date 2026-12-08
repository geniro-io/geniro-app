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

describe('McpServerListsStore — the last outcome', () => {
  const OUTCOME = {
    ok: true,
    unauthorized: false,
    at: '2026-12-07T10:00:00.000Z',
  };

  it('reads back after a restart how the last connection went, beside the lists', async () => {
    const file = fileIn();
    const before = new McpServerListsStore(file);
    before.remember(ID, 'hash-1', 'tools', TOOLS);
    before.rememberOutcome(ID, 'hash-1', OUTCOME);
    before.remember(ID, 'hash-1', 'prompts', { prompts: [] });
    await before.flushed();

    const after = new McpServerListsStore(file);

    expect(after.knownOutcome(ID, 'hash-1')).toEqual(OUTCOME);
    expect(after.known(ID, 'hash-1', 'tools')).toEqual(TOOLS);
    expect(after.knownOutcome(ID, 'hash-2')).toBeNull();
  });

  it('keeps a worded reason across a restart, and never a reason a server or command wrote', async () => {
    const file = fileIn();
    const worded = new McpServerListsStore(file);
    worded.rememberOutcome(ID, 'hash-1', {
      ...OUTCOME,
      ok: false,
      reason: 'Connection refused — 127.0.0.1:9',
    });
    await worded.flushed();
    expect(new McpServerListsStore(file).knownOutcome(ID, 'hash-1')).toEqual({
      ...OUTCOME,
      ok: false,
      reason: 'Connection refused — 127.0.0.1:9',
    });

    const store = new McpServerListsStore(file);
    store.rememberOutcome(ID, 'hash-1', {
      ...OUTCOME,
      ok: false,
      reason: 'connect refused at https://example.test/?key=secret',
    });
    await store.flushed();

    const text = readFileSync(file, 'utf8');
    expect(text).not.toContain('refused');
    expect(text).not.toContain('secret');
    expect(new McpServerListsStore(file).knownOutcome(ID, 'hash-1')).toEqual({
      ...OUTCOME,
      ok: false,
    });
  });

  it('drops the outcome with the lists when the server file changes', () => {
    const store = new McpServerListsStore(fileIn());
    store.rememberOutcome(ID, 'hash-1', OUTCOME);

    store.remember(ID, 'hash-2', 'tools', TOOLS);

    expect(store.knownOutcome(ID, 'hash-2')).toBeNull();
    expect(store.knownOutcome(ID, 'hash-1')).toBeNull();
  });
});
