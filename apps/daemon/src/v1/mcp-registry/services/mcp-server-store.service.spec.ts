import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { BadRequestException } from '@packages/common';
import { describe, expect, it } from 'vitest';

import { tempDir } from '../../agents/__tests__/temp-dir';
import { McpServerFileSchema } from '../mcp-registry.types';
import { mcpServerFileText } from '../utils/mcp-server-file';
import { McpRegistryEventBus } from './mcp-registry-events.bus';
import { McpServerStoreService } from './mcp-server-store.service';

const LINEAR = mcpServerFileText(
  McpServerFileSchema.parse({
    name: 'linear',
    kind: 'remote',
    url: 'https://mcp.linear.app/mcp',
    auth: 'oauth',
  }),
);

describe('McpServerStoreService', () => {
  it('keeps the global list in <root>/global and a project list in <root>/projects/<id>', () => {
    const root = tempDir('mcp-store-root-');
    const store = new McpServerStoreService({ root });

    expect(store.files(null).dir).toBe(join(root, 'global'));
    expect(store.files('0f8fad5b').dir).toBe(
      join(root, 'projects', '0f8fad5b'),
    );
  });

  it('writes the approved copy beside the file when the user approves it', async () => {
    const root = tempDir('mcp-store-root-');
    const store = new McpServerStoreService({ root });

    await store.files(null).write('linear', LINEAR, { approve: true });

    expect(readFileSync(join(root, 'global', 'linear.mcp.yaml'), 'utf8')).toBe(
      LINEAR,
    );
    expect(
      readFileSync(
        join(root, 'global', '.approved', 'linear.mcp.yaml'),
        'utf8',
      ),
    ).toBe(LINEAR);
  });

  it('leaves a file it wrote without the user approving it unapproved', async () => {
    const root = tempDir('mcp-store-root-');
    const store = new McpServerStoreService({ root });

    const stored = await store
      .files(null)
      .write('linear', LINEAR, { approve: false });

    expect(stored.state).toBe('unapproved');
    expect(
      existsSync(join(root, 'global', '.approved', 'linear.mcp.yaml')),
    ).toBe(false);
  });

  it('reads a hand edit as changed, until the user approves it again', async () => {
    const root = tempDir('mcp-store-root-');
    const store = new McpServerStoreService({ root });
    await store.files(null).write('linear', LINEAR, { approve: true });

    writeFileSync(
      join(root, 'global', 'linear.mcp.yaml'),
      LINEAR.replace('auth: oauth', 'auth: none'),
    );

    expect((await store.files(null).get('linear'))?.state).toBe('changed');
  });

  it("removes a project's folder with every server in it", async () => {
    const root = tempDir('mcp-store-root-');
    const store = new McpServerStoreService({ root });
    await store.files('0f8fad5b').write('linear', LINEAR, { approve: true });

    await store.removeProject('0f8fad5b');

    expect(existsSync(join(root, 'projects', '0f8fad5b'))).toBe(false);
  });

  it('publishes each change to a list on the registry bus, under its project or as global', async () => {
    const bus = new McpRegistryEventBus();
    const seen: unknown[] = [];
    bus.allChanges().subscribe((event) => seen.push(event));
    const store = new McpServerStoreService(
      { root: tempDir('mcp-store-root-') },
      bus,
    );
    const global = store.files(null);

    const written = await global.write('linear', LINEAR, { approve: false });
    await global.approve('linear', written.hash);
    await global.delete('linear');
    await store.files('0f8fad5b').write('linear', LINEAR, { approve: true });
    await store.removeProject('0f8fad5b');

    expect(seen).toEqual([
      { scope: 'global', reason: 'changed' },
      { scope: 'global', reason: 'changed' },
      { scope: 'global', reason: 'changed' },
      { scope: '0f8fad5b', reason: 'changed' },
      { scope: '0f8fad5b', reason: 'changed' },
    ]);
  });

  it('refuses a malformed project id with MCP_SERVER_SCOPE_INVALID', async () => {
    const store = new McpServerStoreService({
      root: tempDir('mcp-store-root-'),
    });
    let thrown: unknown = null;
    try {
      store.files('../x');
    } catch (error) {
      thrown = error;
    }

    expect(thrown).toBeInstanceOf(BadRequestException);
    expect(thrown).toMatchObject({ errorCode: 'MCP_SERVER_SCOPE_INVALID' });
    await expect(store.removeProject('../x')).rejects.toMatchObject({
      errorCode: 'MCP_SERVER_SCOPE_INVALID',
    });
  });

  it('refuses a project id that is not one path segment', async () => {
    const store = new McpServerStoreService({
      root: tempDir('mcp-store-root-'),
    });

    expect(() => store.files('../escape')).toThrow(/not a project id/);
    await expect(store.removeProject('a/b')).rejects.toThrow(
      /not a project id/,
    );
  });
});
