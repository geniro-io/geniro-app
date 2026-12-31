import { describe, expect, it } from 'vitest';

import type { AgentMcpServerSource } from '../adapters/adapter.types';
import { connectionKeysOf } from './connection-identity';

const FOLDER = '/repo';

const source = (
  name: string,
  definition: Record<string, unknown>,
  scope: AgentMcpServerSource['scope'] = 'user',
): AgentMcpServerSource => ({
  scope,
  folder: scope === 'user' ? null : FOLDER,
  name,
  definition,
  file: null,
});

/** The key of one server as an account that defines it so lists it. */
const keyOf = (
  definition: Record<string, unknown> | null,
  target: string | null = null,
): string | undefined =>
  connectionKeysOf(
    [{ name: 'it', target }],
    definition === null ? [] : [source('it', definition)],
    FOLDER,
  ).get('it');

describe('connectionKeysOf', () => {
  it('takes one address for one connection, however its host and its end are written and whoever lists it', () => {
    const connector = keyOf(null, 'https://mcp.linear.app/mcp');
    expect(connector).toBeDefined();
    expect(keyOf({ type: 'http', url: 'https://MCP.linear.app/mcp/' })).toBe(
      connector,
    );
    expect(keyOf({ url: 'https://mcp.linear.app/MCP' })).not.toBe(connector);
    expect(keyOf({ url: 'https://mcp.linear.app/mcp?team=a' })).not.toBe(
      connector,
    );
  });

  it('tells apart one address with other headers and one command with another argument or environment', () => {
    const url = 'https://mcp.example.com';
    const command = {
      command: 'npx',
      args: ['server'],
      env: { A: '1', B: '2' },
    };
    expect(keyOf({ url, headers: { Authorization: 'one' } })).not.toBe(
      keyOf({ url, headers: { Authorization: 'two' } }),
    );
    expect(keyOf({ url, headers: { authorization: 'one' } })).toBe(
      keyOf({ url, http_headers: { Authorization: 'one' } }),
    );
    expect(keyOf(command)).toBe(keyOf({ ...command, env: { B: '2', A: '1' } }));
    expect(keyOf({ ...command, env: { A: '1', B: '3' } })).not.toBe(
      keyOf(command),
    );
    expect(keyOf({ ...command, args: ['server', '--x'] })).not.toBe(
      keyOf(command),
    );
  });

  it('gives no key to what names no address and no definition', () => {
    expect(keyOf(null, 'npx some-server')).toBeUndefined();
    expect(keyOf(null, null)).toBeUndefined();
  });

  it('goes by the folder’s definition where it hides the user’s', () => {
    const own = source('it', { url: 'https://a.example' });
    const here = source('it', { url: 'https://b.example' }, 'project');
    expect(
      connectionKeysOf([{ name: 'it', target: null }], [own, here], FOLDER).get(
        'it',
      ),
    ).toBe(keyOf({ url: 'https://b.example' }));
    expect(
      connectionKeysOf([{ name: 'it', target: null }], [own, here], '/x').get(
        'it',
      ),
    ).toBe(keyOf({ url: 'https://a.example' }));
  });
});
