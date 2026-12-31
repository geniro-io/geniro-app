import { createHmac, randomBytes } from 'node:crypto';

import type { AgentMcpServerSource } from '../adapters/adapter.types';

/** New on every launch: a definition holds keys, and nobody may guess one from its hash. */
const LAUNCH_KEY = randomBytes(32);

/** What an app writes about a connection that says nothing of what it is: how it is spelled, and whether it is on. */
const NOT_A_SETTING = new Set(['type', 'transport', 'enabled', 'disabled']);

const HEADER_FIELDS = ['headers', 'http_headers'];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** `value` with its keys in one order and everything empty left out; undefined where nothing is left. */
function settled(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.length === 0
      ? undefined
      : value.map((item) => settled(item) ?? null);
  }
  if (!isRecord(value)) {
    return value ?? undefined;
  }
  const kept = Object.entries(value)
    .map(([key, item]) => [key, settled(item)] as const)
    .filter(([, item]) => item !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : 1));
  return kept.length === 0 ? undefined : kept;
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

/** The headers of a definition under one field, whichever its app calls them by. */
function headersOf(
  definition: Readonly<Record<string, unknown>>,
): Record<string, unknown> {
  return Object.fromEntries(
    HEADER_FIELDS.flatMap((field) => {
      const headers = definition[field];
      return isRecord(headers) ? Object.entries(headers) : [];
    }).map(([name, value]) => [name.toLowerCase(), value]),
  );
}

/** All that a definition says a connection is, in one form; null where it names neither an address nor a command. */
function definitionOf(definition: Readonly<Record<string, unknown>>): unknown {
  const { url, command } = definition;
  const address = typeof url === 'string' ? addressOf(url) : null;
  if (
    typeof url === 'string' ? address === null : typeof command !== 'string'
  ) {
    return null;
  }
  const others = Object.entries(definition).filter(
    ([field]) => !NOT_A_SETTING.has(field) && !HEADER_FIELDS.includes(field),
  );
  return settled({
    ...Object.fromEntries(others),
    ...(address === null ? {} : { url: address }),
    headers: headersOf(definition),
  });
}

/**
 * One opaque key for each connection of a listing that another account may have
 * too: equal only where the whole address or command, its arguments and every
 * setting beside them are. A connection no file defines has its listed address
 * alone, and none where the CLI names no address: it is then never joined.
 */
export function connectionKeysOf(
  rows: readonly { name: string; target: string | null }[],
  inForce: ReadonlyMap<string, AgentMcpServerSource>,
): Map<string, string> {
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

/** The definition each name goes by in `folder`, the closest one first, as the CLIs do. */
export function definitionsInForce(
  sources: readonly AgentMcpServerSource[],
  folder: string,
): Map<string, AgentMcpServerSource> {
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
  return inForce;
}
