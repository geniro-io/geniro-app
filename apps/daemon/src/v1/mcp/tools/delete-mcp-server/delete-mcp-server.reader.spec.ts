import { describe, expect, it } from 'vitest';

import { readDeleteMcpServerArgs } from './delete-mcp-server.reader';

describe('readDeleteMcpServerArgs', () => {
  it('reads the name, scope and project', () => {
    expect(
      readDeleteMcpServerArgs({
        name: 'docs',
        scope: 'project',
        project: 'atlas',
      }),
    ).toEqual({
      ok: true,
      query: { name: 'docs', scope: 'project', project: 'atlas' },
    });
  });

  it('refuses a name that is not a registry name', () => {
    expect(readDeleteMcpServerArgs({ name: 'Docs Server' }).ok).toBe(false);
  });

  it('refuses an argument it does not know', () => {
    expect(readDeleteMcpServerArgs({ name: 'docs', force: true }).ok).toBe(
      false,
    );
  });
});
