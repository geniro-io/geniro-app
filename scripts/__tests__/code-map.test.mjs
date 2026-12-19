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

const BASES = [
  '',
  'apps/ui/src/renderer/',
  'apps/ui/src/main/',
  'apps/ui/src/',
  'apps/daemon/src/v1/agents/',
  'apps/daemon/src/v1/',
  'apps/daemon/src/',
  '.claude/rules/',
  'docs/',
];

const read = (path) => readFileSync(join(REPO, path), 'utf8');
const looksLikeAPath = (token) =>
  !/[\s*<>{}$()]/.test(token) &&
  (token.includes('/') || /\.[a-z]+$/.test(token));
const pathsIn = (path) =>
  [
    ...read(path)
      .replace(/```[\s\S]*?```/g, '')
      .matchAll(/`([^`\n]+)`/g),
  ]
    .map((match) => match[1])
    .filter(looksLikeAPath);

describe('the navigation docs', () => {
  for (const doc of [MAP, ...READMES]) {
    it(`${doc} names only files, folders and rules that exist`, () => {
      const missing = pathsIn(doc).filter(
        (token) =>
          ![...BASES, `${dirname(doc)}/`].some((base) =>
            existsSync(join(REPO, base, token)),
          ),
      );
      assert.deepEqual(missing, []);
    });
  }

  it('the code map names enough paths to be a map', () => {
    assert.ok(pathsIn(MAP).length > 150);
  });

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
