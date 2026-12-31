import { createHmac, randomBytes } from 'node:crypto';

import type { AgentMcpServerSource } from '../adapters/adapter.types';

/** New on every launch: a definition holds keys, and nobody may guess one from its hash. */
const LAUNCH_KEY = randomBytes(32);

function textFields(value: unknown): [string, string][] {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? Object.entries(value)
        .filter((entry): entry is [string, string] => {
          return typeof entry[1] === 'string';
        })
        .sort(([a], [b]) => a.localeCompare(b))
    : [];
}

/** An address with its host in one case and no last slash; null for what is none. */
function addressOf(text: string): string | null {
  if (!/^https?:\/\//i.test(text)) {
    return null;
  }
  try {
    return new URL(text).href.replace(/\/+$/, '');
  } catch {
    return null;
  }
}

function headersOf(...sets: unknown[]): [string, string][] {
  return sets
    .flatMap(textFields)
    .map(([name, value]): [string, string] => [name.toLowerCase(), value])
    .sort(([a], [b]) => a.localeCompare(b));
}

function definitionOf(definition: Readonly<Record<string, unknown>>): unknown {
  if (typeof definition.url === 'string') {
    const address = addressOf(definition.url);
    return address === null
      ? null
      : [
          'address',
          address,
          headersOf(definition.headers, definition.http_headers),
          headersOf(definition.env_http_headers),
          definition.bearer_token_env_var ?? null,
        ];
  }
  return typeof definition.command === 'string'
    ? [
        'command',
        definition.command,
        Array.isArray(definition.args) ? definition.args : [],
        textFields(definition.env),
        definition.cwd ?? null,
      ]
    : null;
}

/**
 * One opaque key for each connection of a listing that another account may have
 * too: equal only where the whole address or command, its arguments, headers
 * and environment are. A connection no file defines has its listed address
 * alone, and none where the CLI names no address: it is then never joined.
 */
export function connectionKeysOf(
  rows: readonly { name: string; target: string | null }[],
  sources: readonly AgentMcpServerSource[],
  folder: string,
): Map<string, string> {
  const rank = ({ scope }: AgentMcpServerSource): number =>
    ['local', 'project', 'user', 'plugin'].indexOf(scope);
  const inForce = new Map<string, AgentMcpServerSource>();
  for (const source of sources) {
    const held = inForce.get(source.name);
    if (
      (source.folder === null || source.folder === folder) &&
      (held === undefined || rank(source) < rank(held))
    ) {
      inForce.set(source.name, source);
    }
  }
  const keys = new Map<string, string>();
  for (const { name, target } of rows) {
    const source = inForce.get(name);
    const address = target === null ? null : addressOf(target);
    const identity =
      source !== undefined
        ? definitionOf(source.definition)
        : address === null
          ? null
          : definitionOf({ url: address });
    if (identity !== null) {
      keys.set(
        name,
        createHmac('sha256', LAUNCH_KEY)
          .update(JSON.stringify(identity))
          .digest('hex')
          .slice(0, 24),
      );
    }
  }
  return keys;
}
