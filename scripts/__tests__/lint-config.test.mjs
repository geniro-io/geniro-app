import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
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

const lintScripts = () => {
  const scripts = new Map();
  for (const parent of ['apps', 'packages']) {
    for (const name of readdirSync(join(REPO, parent))) {
      const manifest = join(REPO, parent, name, 'package.json');
      const { lint, 'lint:fix': fix } = JSON.parse(
        readFileSync(manifest, 'utf8'),
      ).scripts;
      const [check, repair] = [lint, fix].map((script) =>
        script.replaceAll('pnpm ', ''),
      );
      scripts.set(`${check}\n${repair}`, { check, repair });
    }
  }
  return [...scripts.values()];
};

for (const { check, repair } of lintScripts()) {
  describe(`a workspace that lints with "${check}"`, () => {
    let dir;
    const sample = () => join(dir, 'src', 'sample.ts');

    before(() => {
      dir = mkdtempSync(join(tmpdir(), 'geniro-lint-'));
      for (const folder of ['src/out', '.storybook']) {
        mkdirSync(join(dir, folder), { recursive: true });
      }
      symlinkSync(join(REPO, 'node_modules'), join(dir, 'node_modules'));
      for (const name of ['.oxlintrc.json', '.gitignore', '.prettierrc']) {
        copyFileSync(join(REPO, name), join(dir, name));
      }
      writeFileSync(
        join(dir, 'eslint.config.mjs'),
        `export { default } from ${JSON.stringify(join(REPO, 'eslint.config.mjs'))};\n`,
      );
      writeFileSync(
        join(dir, 'tsconfig.json'),
        JSON.stringify({
          compilerOptions: { strict: true, noEmit: true, types: [] },
          include: ['src/**/*', '.storybook/**/*'],
        }),
      );
      writeFileSync(
        join(dir, '.storybook', 'main.ts'),
        'export const main = 1;\n',
      );
      spawnSync('git', ['init', '-q'], { cwd: dir });
    });
    after(() => rmSync(dir, { recursive: true, force: true }));

    const run = (script) =>
      spawnSync('sh', ['-c', script], {
        cwd: dir,
        encoding: 'utf8',
        env: {
          ...process.env,
          PATH: `${join(REPO, 'node_modules', '.bin')}${delimiter}${process.env.PATH}`,
        },
      });

    it('formats what an oxlint fix leaves, in one run of lint:fix', () => {
      writeFileSync(
        sample(),
        `declare const text: string;
export const nameThatMakesTheEntireAssignmentAlmostReachThePrintWidth =
  text as string;
`,
      );
      const fixed = run(repair);

      assert.equal(fixed.status, 0, fixed.stdout + fixed.stderr);
      assert.equal(
        readFileSync(sample(), 'utf8'),
        `declare const text: string;
export const nameThatMakesTheEntireAssignmentAlmostReachThePrintWidth = text;
`,
      );
      const checked = run(check);
      assert.equal(checked.status, 0, checked.stdout + checked.stderr);
    });

    it('fixes what each linter can and fails when either has something left', () => {
      const remaining = {
        eslint: "export const kept: unknown = eval('0');",
        oxlint: 'Promise.resolve(1);',
      };
      for (const [linter, line] of Object.entries(remaining)) {
        writeFileSync(
          sample(),
          `declare const text: string;\nexport const same = text as string\n${line}\n`,
        );

        assert.notEqual(run(repair).status, 0, linter);
        assert.equal(
          readFileSync(sample(), 'utf8'),
          `declare const text: string;\nexport const same = text;\n${line}\n`,
          linter,
        );
      }
    });

    it('fails when an eslint fix leaves something for oxlint', () => {
      writeFileSync(
        sample(),
        "let mode = 'on';\nexport const kept = mode as 'on';\n",
      );
      const fixed = run(repair);

      assert.match(readFileSync(sample(), 'utf8'), /^const mode/);
      assert.notEqual(fixed.status, 0);
      assert.match(fixed.stdout, /no-unnecessary-type-assertion/);
    });

    it('checks a file git ignores, and skips generated files and node_modules', () => {
      writeFileSync(sample(), 'export const clean = 1;\n');
      writeFileSync(
        join(dir, 'src', 'made.gen.ts'),
        'Promise.resolve(1);\nexport {};\n',
      );
      const dependency = join(dir, 'src', 'node_modules', 'dependency');
      mkdirSync(dependency, { recursive: true });
      writeFileSync(
        join(dependency, 'index.ts'),
        'Promise.resolve(1);\nexport {};\n',
      );
      const clean = run(check);
      assert.equal(clean.status, 0, clean.stdout + clean.stderr);

      const ignored = join(dir, 'src', 'out', 'ignored.ts');
      writeFileSync(ignored, 'Promise.resolve(1);\nexport {};\n');
      const checked = run(check);
      rmSync(ignored);
      assert.notEqual(checked.status, 0);
      assert.match(checked.stdout, /src\/out\/ignored\.ts/);
      assert.match(checked.stdout, /no-floating-promises/);
      assert.doesNotMatch(checked.stdout, /node_modules/);
    });
  });
}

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
