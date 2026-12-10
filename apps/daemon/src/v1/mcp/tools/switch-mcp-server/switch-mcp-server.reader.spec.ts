import { describe, expect, it } from 'vitest';

import { readSwitchMcpServerArgs } from './switch-mcp-server.reader';

describe('readSwitchMcpServerArgs', () => {
  it('reads on and defaults where to everywhere', () => {
    expect(readSwitchMcpServerArgs({ name: 'docs', on: false })).toEqual({
      ok: true,
      query: { name: 'docs', on: false, where: 'everywhere' },
    });
  });

  it('reads a project switch with its project', () => {
    expect(
      readSwitchMcpServerArgs({
        name: 'docs',
        on: true,
        where: 'project',
        project: 'atlas',
      }),
    ).toEqual({
      ok: true,
      query: { name: 'docs', on: true, where: 'project', project: 'atlas' },
    });
  });

  it('refuses a switch that says no on or off', () => {
    expect(readSwitchMcpServerArgs({ name: 'docs' }).ok).toBe(false);
  });

  it('refuses a name that is not a registry name', () => {
    expect(readSwitchMcpServerArgs({ name: 'Docs Server', on: true }).ok).toBe(
      false,
    );
  });

  it('refuses an argument it does not know', () => {
    expect(
      readSwitchMcpServerArgs({ name: 'docs', on: true, enabled: true }).ok,
    ).toBe(false);
  });
});
