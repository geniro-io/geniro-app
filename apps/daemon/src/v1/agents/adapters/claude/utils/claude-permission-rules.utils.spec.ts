import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  decideScriptAction,
  ruleVerdict,
} from '../../../utils/script-action-policy';
import type { ScriptPolicyPlace } from '../../adapter.types';
import { ClaudeAdapter } from '../claude.adapter';

let root: string;
let home: string;
let cwd: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'claude-script-rules-'));
  home = join(root, 'home');
  cwd = join(root, 'project');
  mkdirSync(home, { recursive: true });
  mkdirSync(cwd, { recursive: true });
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

function writeJson(path: string, value: unknown): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(value));
}

function placeIn(configDir: string | null = null): ScriptPolicyPlace {
  return { cwd, configDir };
}

const adapter = (): ClaudeAdapter => new ClaudeAdapter({ homeDir: home });

describe('ClaudeAdapter.readScriptPermissionRules', () => {
  it('reads every grammar form of the allow, ask and deny lists', async () => {
    writeJson(join(cwd, '.claude/settings.json'), {
      permissions: {
        allow: [
          'Bash(npm:*)',
          'Bash(git status)',
          'Read(./docs/**)',
          'Read(src/*.ts)',
          'mcp__github',
          'Edit(src/**)',
          'WebFetch(domain:example.com)',
        ],
        ask: [
          'Bash(git * main)',
          'Read(/secrets/**)',
          'mcp__linear__create_issue',
        ],
        deny: [
          'Read(//etc/**)',
          'Read(~/.ssh/**)',
          'Bash(rm -rf *)',
          'mcp__github__*',
        ],
      },
    });

    expect(await adapter().readScriptPermissionRules(placeIn())).toEqual({
      rules: {
        allow: [
          { kind: 'command', match: 'prefix', command: 'npm' },
          { kind: 'command', match: 'exact', command: 'git status' },
          { kind: 'read', base: cwd, pattern: 'docs/**' },
          { kind: 'read', base: cwd, pattern: 'src/*.ts' },
          { kind: 'mcp', server: 'github', tool: null },
          { kind: 'edit', base: cwd, pattern: 'src/**' },
        ],
        ask: [
          { kind: 'command', match: 'wildcard', pattern: 'git * main' },
          { kind: 'read', base: cwd, pattern: '/secrets/**' },
          { kind: 'mcp', server: 'linear', tool: 'create_issue' },
        ],
        deny: [
          { kind: 'read', base: '/', pattern: '/etc/**' },
          { kind: 'read', base: home, pattern: '/.ssh/**' },
          { kind: 'command', match: 'wildcard', pattern: 'rm -rf *' },
          { kind: 'mcp', server: 'github', tool: null },
        ],
      },
    });
  });

  it.each([
    ['deny', 'mcp__geniro_billing__lookup_invoice'],
    ['deny', 'mcp__geniro_billing'],
    ['deny', 'mcp__geniro_billing__*'],
    ['deny', 'mcp__geniro_billing__lookup_*'],
    ['deny', 'mcp__geniro_*'],
    ['deny', 'mcp__billing__lookup_invoice'],
    ['ask', 'mcp__geniro_billing__lookup_invoice'],
    ['ask', 'mcp__billing__lookup_invoice'],
  ] as const)(
    "holds a Geniro server's tool to the %s rule %s",
    async (list, rule) => {
      writeJson(join(cwd, '.claude/settings.json'), {
        permissions: { [list]: [rule] },
      });

      const reading = await adapter().readScriptPermissionRules(placeIn());

      expect(
        'rules' in reading &&
          ruleVerdict(reading.rules, {
            class: 'mcp',
            toolName: 'mcp__geniro_billing__lookup_invoice',
            server: 'billing',
            tool: 'lookup_invoice',
            listedAs: { server: 'geniro_billing', tool: 'lookup_invoice' },
          }),
      ).toBe(list);
    },
  );

  it.each([
    ['Edit(./locked.txt)', 'allow'],
    ['Edit', 'allow'],
    ['Write', 'allow'],
    ['Write(./locked.txt)', 'allow'],
    ['NotebookEdit', 'allow'],
    ['Read(./.env)', 'allow'],
    ['Read', 'allow'],
    ['WebFetch(domain:example.com)', 'allow'],
    ['mcp__github', 'allow'],
    ['Bash(mkfs:*)', 'card'],
  ])(
    'keeps the card of a line nobody can read in auto while %s is denied in another file than the ask rule, and adds none where no command rule asks',
    async (denied, alone) => {
      const line = async (): Promise<string> => {
        const reading = await adapter().readScriptPermissionRules(placeIn());
        return decideScriptAction({
          action: { class: 'command', command: 'echo $((1+1))', cwd },
          mode: 'auto',
          readOnly: false,
          shellRefusal: null,
          rules: 'rules' in reading ? reading.rules : null,
          hook: null,
          granted: false,
          hostDecision: null,
        }).kind;
      };
      writeJson(join(home, '.claude/settings.json'), {
        permissions: { ask: ['Bash(gsutil rm:*)'] },
      });
      expect(await line()).toBe('allow');

      writeJson(join(cwd, '.claude/settings.local.json'), {
        permissions: { deny: [denied] },
      });
      expect(await line()).toBe('card');

      writeJson(join(home, '.claude/settings.json'), {});
      expect(await line()).toBe(alone);
    },
  );

  it('reads Edit(…) as every change to its path, a bare Edit or Write as its own tool everywhere, and a denied Write(…) as a rule that matches nothing', async () => {
    writeJson(join(cwd, '.claude/settings.json'), {
      permissions: {
        deny: ['Edit(//etc/**)', 'Write(./docs/**)', 'Edit', 'Write'],
      },
    });

    expect(await adapter().readScriptPermissionRules(placeIn())).toEqual({
      rules: {
        allow: [],
        ask: [],
        deny: [
          { kind: 'edit', base: '/', pattern: '/etc/**' },
          { kind: 'other' },
          { kind: 'edit', base: '/', pattern: '**', only: 'edit' },
          { kind: 'edit', base: '/', pattern: '**', only: 'write' },
        ],
      },
    });
  });

  it('reads a bare Bash and Bash(*) as every command', async () => {
    writeJson(join(home, '.claude/settings.json'), {
      permissions: { allow: ['Bash', 'Bash(*)'] },
    });

    expect(await adapter().readScriptPermissionRules(placeIn())).toEqual({
      rules: {
        allow: [
          { kind: 'command', match: 'any' },
          { kind: 'command', match: 'any' },
        ],
        ask: [],
        deny: [],
      },
    });
  });

  it('merges the lists of every settings file, in file order', async () => {
    writeJson(join(home, '.claude/settings.json'), {
      permissions: { deny: ['Bash(curl:*)'] },
    });
    writeJson(join(cwd, '.claude/settings.json'), {
      permissions: { deny: ['Bash(wget:*)'] },
    });
    writeJson(join(cwd, '.claude/settings.local.json'), {
      permissions: { deny: ['Read(/.env)'] },
    });

    expect(await adapter().readScriptPermissionRules(placeIn())).toMatchObject({
      rules: {
        deny: [
          { kind: 'command', match: 'prefix', command: 'curl' },
          { kind: 'command', match: 'prefix', command: 'wget' },
          { kind: 'read', base: cwd, pattern: '/.env' },
        ],
      },
    });
  });

  it('reads the profile settings file in place of the home one when a profile is named', async () => {
    const profile = join(root, 'profile');
    writeJson(join(home, '.claude/settings.json'), {
      permissions: { deny: ['Bash(curl:*)'] },
    });
    writeJson(join(profile, 'settings.json'), {
      permissions: { allow: ['Read(/notes/**)'] },
    });

    expect(await adapter().readScriptPermissionRules(placeIn(profile))).toEqual(
      {
        rules: {
          allow: [{ kind: 'read', base: home, pattern: '/notes/**' }],
          ask: [],
          deny: [],
        },
      },
    );
  });

  it('returns empty lists when no settings file has a permissions key', async () => {
    writeJson(join(home, '.claude/settings.json'), { model: 'opus' });

    expect(await adapter().readScriptPermissionRules(placeIn())).toEqual({
      rules: { allow: [], ask: [], deny: [] },
    });
  });

  it('skips an entry it cannot read as a rule', async () => {
    writeJson(join(cwd, '.claude/settings.json'), {
      permissions: {
        allow: ['Bash(', 'Bash()', 'Read', 'mcp__', '', 'Edit()', 42],
      },
    });

    expect(await adapter().readScriptPermissionRules(placeIn())).toEqual({
      rules: { allow: [], ask: [], deny: [] },
    });
  });

  it('refuses a settings file that is not a JSON object', async () => {
    mkdirSync(join(cwd, '.claude'), { recursive: true });
    writeFileSync(join(cwd, '.claude/settings.local.json'), '[]');

    await expect(
      adapter().readScriptPermissionRules(placeIn()),
    ).rejects.toThrow(/does not hold a JSON object/);
  });

  it('refuses a settings path that cannot be read as a file', async () => {
    mkdirSync(join(cwd, '.claude/settings.local.json'), { recursive: true });

    await expect(
      adapter().readScriptPermissionRules(placeIn()),
    ).rejects.toThrow(/Cannot read Claude's settings file/);
  });

  it('refuses a settings file that cannot be parsed', async () => {
    mkdirSync(join(cwd, '.claude'), { recursive: true });
    writeFileSync(
      join(cwd, '.claude/settings.local.json'),
      '{ "permissions": ',
    );

    await expect(
      adapter().readScriptPermissionRules(placeIn()),
    ).rejects.toThrow(/settings\.local\.json/);
  });
});

describe('ClaudeAdapter.readScriptPermissionRules, empty parts', () => {
  it('skips a list that is not an array and a rule with an empty part', async () => {
    writeJson(join(cwd, '.claude/settings.json'), {
      permissions: {
        allow: 'Bash',
        ask: ['Bash(:*)', 'Read(./)', 'mcp__github__'],
      },
    });

    expect(await adapter().readScriptPermissionRules(placeIn())).toEqual({
      rules: { allow: [], ask: [], deny: [] },
    });
  });
});
