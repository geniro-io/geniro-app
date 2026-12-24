import { asRecord } from '../../../utils/json-util';
import type {
  ScriptPermissionRule,
  ScriptPermissionRules,
} from '../../adapter.types';
import {
  CLAUDE_FILE_EDIT_TOOL_NAME,
  CLAUDE_FILE_READ_TOOL_NAME,
  CLAUDE_FILE_WRITE_TOOL_NAME,
  CLAUDE_MCP_TOOL_PREFIX,
  CLAUDE_PERMISSION_LIST_KEYS,
  CLAUDE_PERMISSIONS_SETTING_KEY,
  CLAUDE_SHELL_TOOL_NAME,
} from '../claude.const';

/** One of the CLI's settings files, already read. */
export interface ClaudeSettingsFile {
  path: string;
  /** The folder a `/p` pattern of a rule in this file is read against. */
  folder: string;
  managed: boolean;
  /**
   * A `settings.local.json`: the folder's own, or the main checkout's
   * (`mainLocalSettingsPath`). Its `disableAllHooks` wins over the shared files'.
   */
  local?: 'own' | 'main';
  settings: Record<string, unknown>;
}

export interface ClaudePermissionFolders {
  cwd: string;
  home: string;
}

const RULE_SHAPE = /^([^(]+)(?:\((.*)\))?$/s;
const MCP_TOOL_SEPARATOR = '__';
const ANY_TEXT = '*';
const PREFIX_SUFFIX = ':*';

export function permissionRulesOf(
  files: ClaudeSettingsFile[],
  folders: ClaudePermissionFolders,
): ScriptPermissionRules {
  const rules: ScriptPermissionRules = { allow: [], ask: [], deny: [] };
  for (const file of files) {
    const permissions = asRecord(file.settings[CLAUDE_PERMISSIONS_SETTING_KEY]);
    if (permissions === null) {
      continue;
    }
    for (const list of CLAUDE_PERMISSION_LIST_KEYS) {
      // claude drops these for an untrusted folder that tracks the file, which Geniro does not check.
      if (list === 'allow' && file.local === 'main') {
        continue;
      }
      const entries: unknown = permissions[list];
      if (!Array.isArray(entries)) {
        continue;
      }
      for (const entry of entries) {
        const rule =
          typeof entry === 'string'
            ? ruleOf(entry, file.folder, folders)
            : null;
        if (rule !== null) {
          rules[list].push(rule);
        } else if (list === 'deny') {
          rules.deny.push({ kind: 'other' });
        }
      }
    }
  }
  return rules;
}

function ruleOf(
  text: string,
  folder: string,
  folders: ClaudePermissionFolders,
): ScriptPermissionRule | null {
  const match = RULE_SHAPE.exec(text.trim());
  if (match === null) {
    return null;
  }
  const [, name = '', content] = match;
  const tool = name.trim();
  if (tool === CLAUDE_SHELL_TOOL_NAME) {
    return shellRuleOf(content);
  }
  if (tool === CLAUDE_FILE_READ_TOOL_NAME) {
    return content === undefined
      ? null
      : pathRuleOf('read', content, folder, folders);
  }
  if (tool === CLAUDE_FILE_EDIT_TOOL_NAME) {
    return content === undefined
      ? everyChange('edit')
      : pathRuleOf('edit', content, folder, folders);
  }
  if (tool === CLAUDE_FILE_WRITE_TOOL_NAME) {
    // A path in a Write rule matches nothing for the CLI (its docs point to
    // Edit(…)); the bare name is the Write tool itself.
    return content === undefined ? everyChange('write') : null;
  }
  if (tool.startsWith(CLAUDE_MCP_TOOL_PREFIX)) {
    return content === undefined
      ? mcpRuleOf(tool.slice(CLAUDE_MCP_TOOL_PREFIX.length))
      : null;
  }
  return null;
}

function shellRuleOf(content: string | undefined): ScriptPermissionRule | null {
  if (content === undefined || content === ANY_TEXT) {
    return { kind: 'command', match: 'any' };
  }
  if (content === '') {
    return null;
  }
  if (content.endsWith(PREFIX_SUFFIX)) {
    const command = content.slice(0, -PREFIX_SUFFIX.length);
    if (command === '') {
      return null;
    }
    return command.includes(ANY_TEXT)
      ? { kind: 'command', match: 'wildcard', pattern: command }
      : { kind: 'command', match: 'prefix', command };
  }
  if (content.includes(ANY_TEXT)) {
    return { kind: 'command', match: 'wildcard', pattern: content };
  }
  return { kind: 'command', match: 'exact', command: content };
}

/** A bare `Edit` or `Write`: every change its own tool makes, anywhere. */
function everyChange(only: 'edit' | 'write'): ScriptPermissionRule {
  return { kind: 'edit', base: '/', pattern: '**', only };
}

/** A `Read(…)` or `Edit(…)` rule's path, read against the folder it names. */
function pathRuleOf(
  kind: 'read' | 'edit',
  content: string,
  folder: string,
  folders: ClaudePermissionFolders,
): ScriptPermissionRule | null {
  const read = (base: string, pattern: string): ScriptPermissionRule | null =>
    pattern === '' ? null : { kind, base, pattern };
  if (content.startsWith('//')) {
    return read('/', content.slice(1));
  }
  if (content.startsWith('~/')) {
    return read(folders.home, content.slice(1));
  }
  if (content.startsWith('/')) {
    return read(folder, content);
  }
  if (content.startsWith('./')) {
    return read(folders.cwd, content.slice(2));
  }
  return read(folders.cwd, content);
}

function mcpRuleOf(name: string): ScriptPermissionRule | null {
  const separator = name.indexOf(MCP_TOOL_SEPARATOR);
  const server = separator === -1 ? name : name.slice(0, separator);
  if (server === '') {
    return null;
  }
  if (separator === -1) {
    return { kind: 'mcp', server, tool: null };
  }
  const tool = name.slice(separator + MCP_TOOL_SEPARATOR.length);
  if (tool === '') {
    return null;
  }
  return { kind: 'mcp', server, tool: tool === ANY_TEXT ? null : tool };
}
