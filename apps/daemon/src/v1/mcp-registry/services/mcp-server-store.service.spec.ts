import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { tempDir } from '../../agents/__tests__/temp-dir';
import { McpServerFileSchema } from '../mcp-registry.types';
import { mcpServerFileText } from '../utils/mcp-server-file';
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
