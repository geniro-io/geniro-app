import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';

import { ESLint } from 'eslint';

const REPO = join(import.meta.dirname, '..', '..');
const OXLINT = join(REPO, 'node_modules', 'oxlint', 'bin', 'oxlint');

const VIOLATIONS = `declare const loose: any;
declare const level: 'low' | 'high';
class Holder {
  value = 1;
  read() {
    return this.value;
  }
}
const holder = new Holder();
const work = async () => {
  await Promise.resolve();
};
const takes = (input: string): string => input;
export function run(sure: string): string {
  work();
  [1].forEach(async () => work());
  const same = sure as string;
  const copy: string = loose;
  const { read } = holder;
  takes(loose);
  loose();
  loose.member;
  work().catch((error) => takes(String(error)));
  switch (level) {
    case 'low':
      throw 'low';
  }
  return loose ?? [same, copy, read];
}
`;
const TYPE_AWARE = [
  'no-floating-promises',
  'no-misused-promises',
  'no-unnecessary-type-assertion',
  'no-unsafe-argument',
  'no-unsafe-assignment',
  'no-unsafe-call',
  'no-unsafe-member-access',
  'no-unsafe-return',
  'only-throw-error',
  'switch-exhaustiveness-check',
  'unbound-method',
  'use-unknown-in-catch-callback-variable',
];
const OFF_IN_SPECS = [
  'no-unsafe-argument',
  'no-unsafe-assignment',
  'no-unsafe-member-access',
  'only-throw-error',
  'unbound-method',
];

describe('the type-aware rules oxlint runs', () => {
  let dir;

  before(() => {
    dir = mkdtempSync(join(tmpdir(), 'geniro-oxlint-'));
    writeFileSync(
      join(dir, 'tsconfig.json'),
      JSON.stringify({
        compilerOptions: {
          strict: true,
          noEmit: true,
          target: 'ES2024',
          types: [],
        },
        include: ['*.ts'],
      }),
    );
  });
  after(() => rmSync(dir, { recursive: true, force: true }));

  const errorsIn = (name) => {
    const file = join(dir, name);
    writeFileSync(file, VIOLATIONS);
    const { status, stdout, stderr } = spawnSync(
      process.execPath,
      [OXLINT, '-c', join(REPO, '.oxlintrc.json'), '-f', 'json', file],
      { cwd: REPO, encoding: 'utf8' },
    );
    assert.equal(status, 1, stderr);
    const errors = JSON.parse(stdout).diagnostics.filter(
      (found) => found.severity === 'error',
    );
    return [
      ...new Set(errors.map((found) => found.code.match(/\((.+)\)$/)[1])),
    ].sort();
  };

  it('fails source that breaks any of them', () => {
    assert.deepEqual(errorsIn('source.ts'), TYPE_AWARE);
  });

  it('lets a spec use untyped fixtures and keeps the rest', () => {
    assert.deepEqual(
      errorsIn('source.spec.ts'),
      TYPE_AWARE.filter((rule) => !OFF_IN_SPECS.includes(rule)),
    );
  });
});

describe('consistent-type-imports without a TypeScript program', () => {
  const eslint = new ESLint({ cwd: REPO });
  const typeImportsAskedOf = async (body) => {
    const [result] = await eslint.lintText(
      `import { Injectable } from '@nestjs/common';\n\nimport { Store } from './store';\n\n${body}`,
      { filePath: join(REPO, 'apps/daemon/src/sample.ts') },
    );
    return result.messages
      .map((message) => message.ruleId)
      .filter((rule) => rule === '@typescript-eslint/consistent-type-imports');
  };

  it('leaves the class Nest injects as a value import', async () => {
    assert.deepEqual(
      await typeImportsAskedOf(
        '@Injectable()\nexport class Reader {\n  constructor(readonly store: Store) {}\n}\n',
      ),
      [],
    );
  });

  it('still asks for a type import where nothing is decorated', async () => {
    assert.equal(
      (
        await typeImportsAskedOf(
          'export const make = Injectable;\nexport type Kept = Store;\n',
        )
      ).length,
      1,
    );
  });
});
