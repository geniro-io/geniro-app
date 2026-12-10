import { describe, expect, it } from 'vitest';

import { readMoveMcpServersArgs } from './move-mcp-servers.reader';

describe('readMoveMcpServersArgs', () => {
  it('reads each server with its name, destination and project', () => {
    expect(
      readMoveMcpServersArgs({
        servers: [
          { key: 'k1', name: 'docs', to: 'global' },
          { key: 'k2', to: 'project', project: 'atlas' },
        ],
      }),
    ).toEqual({
      ok: true,
      query: {
        servers: [
          { key: 'k1', name: 'docs', to: 'global' },
          { key: 'k2', to: 'project', project: 'atlas' },
        ],
      },
    });
  });

  it('refuses a move with no server', () => {
    expect(readMoveMcpServersArgs({ servers: [] }).ok).toBe(false);
  });

  it('refuses more than twenty servers at once', () => {
    const servers = Array.from({ length: 21 }, (_, i) => ({ key: `k${i}` }));

    expect(readMoveMcpServersArgs({ servers }).ok).toBe(false);
  });

  it('refuses a name that is not a registry name', () => {
    expect(
      readMoveMcpServersArgs({ servers: [{ key: 'k1', name: 'Docs Server' }] })
        .ok,
    ).toBe(false);
  });

  it('refuses an argument it does not know inside a server', () => {
    expect(
      readMoveMcpServersArgs({ servers: [{ key: 'k1', force: true }] }).ok,
    ).toBe(false);
  });
});
