import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { describe, it } from 'node:test';

const REPO = join(import.meta.dirname, '..', '..');
const MAP = 'docs/code-map.md';
const READMES = [
  'apps/ui/src/renderer/chats/README.md',
  'apps/daemon/src/v1/agents/README.md',
];

const RULES = '.claude/rules/';
const LAYERS = {
  ui: 'apps/ui/src/renderer/',
  main: 'apps/ui/src/main/',
  daemon: 'apps/daemon/src/v1/',
  docs: 'docs/',
};

const read = (path) => readFileSync(join(REPO, path), 'utf8');
const looksLikeAPath = (token) =>
  !/[\s*<>{}$()]/.test(token) &&
  (token.includes('/') || /\.[a-z]+$/.test(token));
const tokensIn = (text) =>
  [...text.matchAll(/`([^`\n]+)`/g)]
    .map((match) => match[1])
    .filter(looksLikeAPath);
const outsideFences = (path) => read(path).replace(/```[\s\S]*?```/g, '');
const exists = (bases, token) =>
  bases.some((base) => existsSync(join(REPO, base, token)));

/** Each link of the map, with the folders it may be relative to. */
const linksOfMap = () => {
  const links = [];
  let base = '';
  for (const line of outsideFences(MAP).split('\n')) {
    const header = /^Base: `([^`]+)`/.exec(line);
    if (header) {
      base = header[1];
      continue;
    }
    if (/^Base: /.test(line)) {
      base = '';
      continue;
    }
    if (!line.startsWith('|') || /^\|\s*(Task|-)/.test(line)) {
      for (const token of tokensIn(line)) {
        links.push({ token, bases: ['', ...Object.values(LAYERS), RULES] });
      }
      continue;
    }
    const [, rule = '', entries = '', crosses = ''] = line
      .split('|')
      .slice(1, -1)
      .map((cell) => cell.trim());
    for (const token of tokensIn(rule)) {
      links.push({ token, bases: [RULES, ''] });
    }
    for (const token of tokensIn(entries)) {
      links.push({ token, bases: [base] });
    }
    let layer = null;
    for (const [, word, token] of crosses.matchAll(
      /\b(daemon|ui|main|docs)\b|`([^`]+)`/g,
    )) {
      if (word) {
        layer = word;
      } else if (looksLikeAPath(token)) {
        links.push({ token, bases: [layer ? LAYERS[layer] : base, ''] });
      }
    }
  }
  return links;
};

describe('the navigation docs', () => {
  it(`${MAP} links only files, folders and rules that exist, each from the folder its table or row names`, () => {
    const missing = linksOfMap()
      .filter(({ token, bases }) => !exists(bases, token))
      .map(({ token, bases }) => `${token} (from ${bases.join(' or ')})`);
    assert.deepEqual(missing, []);
  });

  for (const doc of READMES) {
    it(`${doc} links only files, folders and rules that exist`, () => {
      const missing = tokensIn(outsideFences(doc)).filter(
        (token) => !exists([`${dirname(doc)}/`, '', RULES], token),
      );
      assert.deepEqual(missing, []);
    });
  }

  it('the code map runs its example test commands on specs that exist', () => {
    const commands = [
      ...read(MAP).matchAll(
        /pnpm --filter @geniro\/(ui|daemon) test:unit (\S+)/g,
      ),
    ];
    assert.ok(commands.length >= 2);
    for (const [, workspace, spec] of commands) {
      assert.ok(
        existsSync(join(REPO, 'apps', workspace, spec)),
        `${workspace}: ${spec}`,
      );
    }
  });

  it('the root AGENTS.md links the code map', () => {
    assert.match(read('AGENTS.md'), /docs\/code-map\.md/);
  });
});
