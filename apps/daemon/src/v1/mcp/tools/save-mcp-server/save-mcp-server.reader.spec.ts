import { describe, expect, it } from 'vitest';

import { readSaveMcpServerArgs } from './save-mcp-server.reader';

describe('readSaveMcpServerArgs', () => {
  it('reads secret_env as secretEnv and keeps the rest of the server', () => {
    expect(
      readSaveMcpServerArgs({
        name: 'docs',
        scope: 'global',
        command: 'npx',
        args: ['-y', 'docs-mcp'],
        env: { PORT: '8080' },
        secret_env: ['API_TOKEN'],
      }),
    ).toEqual({
      ok: true,
      query: {
        name: 'docs',
        scope: 'global',
        command: 'npx',
        args: ['-y', 'docs-mcp'],
        env: { PORT: '8080' },
        secretEnv: ['API_TOKEN'],
      },
    });
  });

  it('refuses a name that is not a registry name', () => {
    expect(readSaveMcpServerArgs({ name: 'Docs', command: 'npx' }).ok).toBe(
      false,
    );
  });

  it('refuses a secret_env name that is not an environment name', () => {
    expect(
      readSaveMcpServerArgs({
        name: 'docs',
        command: 'npx',
        secret_env: ['api-token'],
      }).ok,
    ).toBe(false);
  });

  it('refuses the camelCase secretEnv, which only the reader makes', () => {
    expect(
      readSaveMcpServerArgs({
        name: 'docs',
        command: 'npx',
        secretEnv: ['API_TOKEN'],
      }).ok,
    ).toBe(false);
  });
});
