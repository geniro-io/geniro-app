import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';

const REPO = join(import.meta.dirname, '..', '..');
const RULES = join(REPO, '.claude', 'rules');

const tracked = execFileSync(
  'git',
  ['ls-files', '--cached', '--others', '--exclude-standard'],
  { cwd: REPO, encoding: 'utf8', maxBuffer: 1 << 28 },
)
  .split('\n')
  .filter(Boolean);

const escape = (text) => text.replace(/[.+?^${}()|[\]\\]/g, '\\$&');

/** A rule's glob: `*` stays inside a folder, `**` crosses folders. */
const matcher = (pattern) =>
  new RegExp(
    `^${pattern
      .split('**/')
      .map((part) =>
        part
          .split('**')
          .map((piece) => piece.split('*').map(escape).join('[^/]*'))
          .join('.*'),
      )
      .join('(?:.*/)?')}$`,
  );

const pathsOf = (rule) =>
  [
    ...(readFileSync(join(RULES, rule), 'utf8').split('---')[1] ?? '').matchAll(
      /^\s+-\s+["'](.+)["']\s*$/gm,
    ),
  ].map((match) => match[1]);

const ruleFiles = () =>
  readdirSync(RULES).filter(
    (rule) => rule.endsWith('.md') && rule !== 'INDEX.md',
  );

describe('the rules under .claude/rules', () => {
  it('writes every path pattern as a quoted list item, the one form this test reads', () => {
    for (const rule of ruleFiles()) {
      const frontmatter =
        readFileSync(join(RULES, rule), 'utf8').split('---')[1] ?? '';
      const items = frontmatter
        .split('\n')
        .filter((line) => /^\s+-\s/.test(line));
      assert.equal(items.length, pathsOf(rule).length, rule);
    }
  });

  it('each path pattern of each rule matches a file of the repository', () => {
    const dead = [];
    for (const rule of ruleFiles()) {
      for (const pattern of pathsOf(rule)) {
        const matches = matcher(pattern);
        if (!tracked.some((file) => matches.test(file))) {
          dead.push(`${rule}: ${pattern}`);
        }
      }
    }
    assert.deepEqual(dead, []);
  });

  it('reads a pattern the way the rules write them', () => {
    assert.ok(matcher('a/**/b*').test('a/x/y/bc.ts'));
    assert.ok(matcher('a/**/b*').test('a/bc.ts'));
    assert.ok(!matcher('a/*/b').test('a/x/y/b'));
    assert.ok(matcher('a/**').test('a/x/y'));
    assert.ok(!matcher('a/b.ts').test('a/bxts'));
  });
});
