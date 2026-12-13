import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it, onTestFinished } from 'vitest';

import { ruleVerdict } from '../../../utils/script-action-policy';
import {
  cursorScriptPermissionRulesOf,
  readCursorScriptPermissionRules,
} from './cursor-permission-rules.utils';

const place = { home: '/Users/tester', cwd: '/work/app' };

const FIXTURE = {
  model: { modelId: 'claude-opus-5' },
  permissions: {
    allow: [
      'Shell(git)',
      'Shell(*)',
      'Shell(npm run *)',
      'Shell(git:*)',
      'Shell(aws:*s3 rm*)',
      'Shell(*:ls)',
      'Read(src/**)',
      'Write(src/**)',
      'Mcp(github:*)',
    ],
    deny: [
      'Shell(rm:*)',
      'Read(.env)',
      'Read(/etc/**)',
      'Read(~/.ssh/**)',
      'Mcp(linear:create_issue)',
      'Write(**)',
    ],
  },
};

const EXPECTED = {
  allow: [
    { kind: 'command', match: 'prefix', command: 'git' },
    { kind: 'command', match: 'any' },
    { kind: 'command', match: 'wildcard', pattern: 'npm run *' },
    { kind: 'command', match: 'prefix', command: 'git' },
    { kind: 'command', match: 'wildcard', pattern: 'aws *s3 rm*' },
    { kind: 'command', match: 'wildcard', pattern: '* ls' },
    { kind: 'read', base: '/work/app', pattern: 'src/**' },
    { kind: 'edit', base: '/work/app', pattern: 'src/**' },
    { kind: 'mcp', server: 'github', tool: null },
  ],
  ask: [],
  deny: [
    { kind: 'command', match: 'prefix', command: 'rm' },
    { kind: 'read', base: '/work/app', pattern: '.env' },
    { kind: 'read', base: '/', pattern: '/etc/**' },
    { kind: 'read', base: '/Users/tester', pattern: '/.ssh/**' },
    { kind: 'mcp', server: 'linear', tool: 'create_issue' },
    { kind: 'edit', base: '/work/app', pattern: '**' },
  ],
};

function tempHome(): string {
  const home = mkdtempSync(join(tmpdir(), 'cursor-perm-'));
  onTestFinished(() => rmSync(home, { recursive: true, force: true }));
  return home;
}

function writeCliConfig(home: string, text: string): void {
  mkdirSync(join(home, '.cursor'));
  writeFileSync(join(home, '.cursor', 'cli-config.json'), text);
}

describe('cursorScriptPermissionRulesOf', () => {
  it('maps each Shell, Read, Write and Mcp rule to what cursor matches', () => {
    expect(cursorScriptPermissionRulesOf(FIXTURE, place)).toEqual(EXPECTED);
  });

  it.each([
    'Mcp(geniro_billing:lookup_invoice)',
    'Mcp(geniro_billing:*)',
    'Mcp(Geniro_Billing:lookup_*)',
    'Mcp(*:lookup_invoice)',
    'Mcp(*:*)',
    'Mcp(billing:lookup_invoice)',
  ])("refuses a Geniro server's tool under the deny rule %s", (rule) => {
    expect(
      ruleVerdict(
        cursorScriptPermissionRulesOf({ permissions: { deny: [rule] } }, place),
        {
          class: 'mcp',
          toolName: 'mcp__geniro_billing__lookup_invoice',
          server: 'billing',
          tool: 'lookup_invoice',
          listedAs: { server: 'geniro_billing', tool: 'lookup_invoice' },
        },
      ),
    ).toBe('deny');
  });

  it('holds no rules when the file has no permissions key', () => {
    expect(cursorScriptPermissionRulesOf({ model: {} }, place)).toEqual({
      allow: [],
      ask: [],
      deny: [],
    });
  });

  it('throws on a permissions value or list of the wrong shape, so the call is refused', () => {
    expect(() =>
      cursorScriptPermissionRulesOf({ permissions: [] }, place),
    ).toThrow('is not an object');
    expect(() =>
      cursorScriptPermissionRulesOf(
        { permissions: { allow: 'Shell(git)' } },
        place,
      ),
    ).toThrow('is not a list');
    expect(() =>
      cursorScriptPermissionRulesOf({ permissions: { deny: [1] } }, place),
    ).toThrow('is not text');
  });
});

describe('readCursorScriptPermissionRules', () => {
  it('reads the default account file under the home folder', async () => {
    const home = tempHome();
    writeCliConfig(home, JSON.stringify(FIXTURE));
    await expect(
      readCursorScriptPermissionRules({ home, cwd: '/work/app' }),
    ).resolves.toEqual(
      cursorScriptPermissionRulesOf(FIXTURE, { home, cwd: '/work/app' }),
    );
    expect(
      cursorScriptPermissionRulesOf(FIXTURE, { home, cwd: '/work/app' }).deny,
    ).toContainEqual({ kind: 'read', base: home, pattern: '/.ssh/**' });
  });

  it('holds no rules when no cli-config.json exists', async () => {
    await expect(
      readCursorScriptPermissionRules({ home: tempHome(), cwd: '/work/app' }),
    ).resolves.toEqual({ allow: [], ask: [], deny: [] });
  });

  it('throws on a cli-config.json it cannot parse', async () => {
    const home = tempHome();
    writeCliConfig(home, '{"permissions": {');
    await expect(
      readCursorScriptPermissionRules({ home, cwd: '/work/app' }),
    ).rejects.toThrow(SyntaxError);
  });
});
