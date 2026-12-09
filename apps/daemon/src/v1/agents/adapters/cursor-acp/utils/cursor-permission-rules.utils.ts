import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import type {
  ScriptPermissionRule,
  ScriptPermissionRules,
} from '../../adapter.types';
import {
  CURSOR_HOME_DIR_NAME,
  CURSOR_PERMISSION_ALLOW_KEY,
  CURSOR_PERMISSION_DENY_KEY,
  CURSOR_PERMISSION_RULE_PATTERN,
  CURSOR_PERMISSIONS_CONFIG_KEY,
  CURSOR_SEEDED_CONFIG_FILE,
} from '../cursor-acp.const';

/** Where the rules are read from (the home folder) and resolved against (the turn's folder). */
export interface CursorScriptPermissionPlace {
  home: string;
  cwd: string;
}

/**
 * The rules of the user's own cli-config.json. An absent file holds no rules;
 * a file that exists and cannot be read or parsed throws, so the caller refuses
 * the call rather than run it past rules nobody could read.
 */
export async function readCursorScriptPermissionRules(
  place: CursorScriptPermissionPlace,
): Promise<ScriptPermissionRules> {
  let text: string;
  try {
    text = await readFile(
      join(place.home, CURSOR_HOME_DIR_NAME, CURSOR_SEEDED_CONFIG_FILE),
      'utf8',
    );
  } catch (error) {
    if (isMissingFile(error)) {
      return noRules();
    }
    throw error;
  }
  const config: unknown = JSON.parse(text);
  return cursorScriptPermissionRulesOf(config, place);
}

/** The rules of a parsed cli-config.json. A permissions value of the wrong shape throws. */
export function cursorScriptPermissionRulesOf(
  config: unknown,
  place: CursorScriptPermissionPlace,
): ScriptPermissionRules {
  const root = recordOf(config);
  if (root === null) {
    throw new Error('cursor: cli-config.json is not a JSON object');
  }
  const permissions = root[CURSOR_PERMISSIONS_CONFIG_KEY];
  if (permissions === undefined) {
    return noRules();
  }
  const lists = recordOf(permissions);
  if (lists === null) {
    throw new Error('cursor: cli-config.json permissions is not an object');
  }
  return {
    allow: ruleList(
      lists[CURSOR_PERMISSION_ALLOW_KEY],
      CURSOR_PERMISSION_ALLOW_KEY,
      place,
    ),
    ask: [],
    deny: ruleList(
      lists[CURSOR_PERMISSION_DENY_KEY],
      CURSOR_PERMISSION_DENY_KEY,
      place,
    ),
  };
}

function ruleList(
  entries: unknown,
  key: string,
  place: CursorScriptPermissionPlace,
): ScriptPermissionRule[] {
  if (entries === undefined) {
    return [];
  }
  if (!Array.isArray(entries)) {
    throw new Error(
      'cursor: cli-config.json permissions.' + key + ' is not a list',
    );
  }
  const rules: ScriptPermissionRule[] = [];
  for (const entry of entries as unknown[]) {
    if (typeof entry !== 'string') {
      throw new Error(
        'cursor: cli-config.json permissions.' +
          key +
          ' holds an entry that is not text',
      );
    }
    const rule = ruleOf(entry, place);
    if (rule !== null) {
      rules.push(rule);
    }
  }
  return rules;
}

function ruleOf(
  text: string,
  place: CursorScriptPermissionPlace,
): ScriptPermissionRule | null {
  const match = CURSOR_PERMISSION_RULE_PATTERN.exec(text);
  if (match === null) {
    return null;
  }
  const kind = match[1];
  const inner = match[2] ?? '';
  switch (kind) {
    case 'Shell':
      return shellRuleOf(inner);
    case 'Read':
      return pathRuleOf('read', inner, place);
    case 'Write':
      return pathRuleOf('edit', inner, place);
    case 'Mcp':
      return mcpRuleOf(inner);
    default:
      return null;
  }
}

function shellRuleOf(inner: string): ScriptPermissionRule | null {
  const pattern = inner.trim();
  if (pattern === '') {
    return null;
  }
  if (pattern === '*') {
    return { kind: 'command', match: 'any' };
  }
  const colon = pattern.indexOf(':');
  if (colon === -1) {
    return pattern.includes('*') ? wildcardRule(pattern) : prefixRule(pattern);
  }
  const executable = pattern.slice(0, colon).trim();
  const args = pattern.slice(colon + 1).trim();
  if (executable === '') {
    return null;
  }
  if (args === '*') {
    return executable.includes('*')
      ? wildcardRule(executable + '*')
      : prefixRule(executable);
  }
  if (args === '') {
    return executable.includes('*')
      ? wildcardRule(executable)
      : exactRule(executable);
  }
  return wildcardRule(executable + ' ' + args);
}

/** A `Read(…)` or `Write(…)` rule's glob, read against the folder it names. */
function pathRuleOf(
  kind: 'read' | 'edit',
  glob: string,
  place: CursorScriptPermissionPlace,
): ScriptPermissionRule | null {
  const pattern = glob.trim();
  if (pattern === '') {
    return null;
  }
  if (pattern.startsWith('~/')) {
    return { kind, base: place.home, pattern: pattern.slice(1) };
  }
  if (pattern.startsWith('/')) {
    return { kind, base: '/', pattern };
  }
  return { kind, base: place.cwd, pattern };
}

function mcpRuleOf(inner: string): ScriptPermissionRule | null {
  const colon = inner.indexOf(':');
  if (colon === -1) {
    return null;
  }
  const server = inner.slice(0, colon).trim();
  const tool = inner.slice(colon + 1).trim();
  if (server === '' || tool === '') {
    return null;
  }
  return { kind: 'mcp', server, tool: tool === '*' ? null : tool };
}

function prefixRule(command: string): ScriptPermissionRule {
  return { kind: 'command', match: 'prefix', command };
}

function exactRule(command: string): ScriptPermissionRule {
  return { kind: 'command', match: 'exact', command };
}

function wildcardRule(pattern: string): ScriptPermissionRule {
  return { kind: 'command', match: 'wildcard', pattern };
}

function noRules(): ScriptPermissionRules {
  return { allow: [], ask: [], deny: [] };
}

function recordOf(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function isMissingFile(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    error.code === 'ENOENT'
  );
}
