import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { before, describe, it } from 'node:test';

const REPO = join(import.meta.dirname, '..', '..');
const TURBO = join(REPO, 'node_modules', '.bin', 'turbo');
const TASKS = ['build', 'check-types', 'lint', 'test:unit'];

const dryRun = () =>
  JSON.parse(
    execFileSync(TURBO, ['run', ...TASKS, '--dry=json'], {
      cwd: REPO,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      maxBuffer: 1 << 30,
    }),
  );

const sourceFiles = (dir, found = []) => {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules') {
      continue;
    }
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      sourceFiles(path, found);
    } else if (/\.(ts|tsx)$/.test(entry.name)) {
      found.push(path);
    }
  }
  return found;
};

describe('what a cached turbo task hashes', () => {
  const hashed = new Map();
  const tasks = new Map();

  before(() => {
    for (const task of dryRun().tasks) {
      tasks.set(task.taskId, task);
      hashed.set(
        task.taskId,
        new Set(
          Object.keys(task.inputs).map((file) =>
            resolve(REPO, task.directory, file),
          ),
        ),
      );
    }
  });

  const tasksOf = (name) =>
    [...tasks.keys()].filter((id) => id.endsWith(`#${name}`));
  const covers = (id, file) => hashed.get(id).has(join(REPO, file));

  it('leaves the UI alone when the daemon or a package changes', () => {
    for (const task of TASKS) {
      assert.deepEqual(tasks.get(`@geniro/ui#${task}`).dependencies, [], task);
    }
  });

  it('has a task for every lint, type-check and test script a workspace defines', () => {
    for (const parent of ['apps', 'packages']) {
      for (const dir of readdirSync(join(REPO, parent))) {
        const manifest = join(REPO, parent, dir, 'package.json');
        if (!existsSync(manifest)) {
          continue;
        }
        const { name, scripts } = JSON.parse(readFileSync(manifest, 'utf8'));
        for (const task of ['lint', 'check-types', 'test:unit']) {
          assert.equal(
            tasks.has(`${name}#${task}`),
            task in scripts,
            `${name}#${task}`,
          );
        }
      }
    }
  });

  describe('lint', () => {
    for (const file of [
      'eslint.config.mjs',
      '.prettierrc',
      '.prettierignore',
      '.editorconfig',
    ]) {
      it(`re-runs when ${file} changes`, () => {
        for (const id of tasksOf('lint')) {
          assert.ok(covers(id, file), `${id} does not hash ${file}`);
        }
      });
    }

    it('hashes every directory its eslint command names', () => {
      for (const id of tasksOf('lint')) {
        const { directory } = tasks.get(id);
        const script = JSON.parse(
          readFileSync(join(REPO, directory, 'package.json'), 'utf8'),
        ).scripts.lint;
        const targets = script
          .match(/eslint\s+([^&|]+)/)[1]
          .split(/\s+/)
          .filter((arg) => arg !== '' && !arg.startsWith('-'));
        for (const target of targets) {
          const files = sourceFiles(join(REPO, directory, target));
          assert.ok(files.length > 0, `${id}: ${target} holds no source`);
          for (const file of files) {
            assert.ok(
              hashed.get(id).has(file),
              `${id} lints ${relative(REPO, file)} without hashing it`,
            );
          }
        }
      }
    });

    it('re-runs a package whose typed rules read a dependency when that dependency changes', () => {
      const dependsOnBuilds = (id) =>
        tasks.get(id).dependencies.filter((dep) => dep.endsWith('#build'));
      assert.ok(dependsOnBuilds('@geniro/daemon#lint').length > 0);
      assert.ok(dependsOnBuilds('@packages/http-server#lint').length > 0);
    });
  });

  describe('check-types', () => {
    it('hashes every file the UI tsconfig includes', () => {
      const id = '@geniro/ui#check-types';
      const include = JSON.parse(
        readFileSync(join(REPO, 'apps/ui/tsconfig.json'), 'utf8'),
      ).include;
      assert.ok(include.includes('.storybook/**/*'));
      for (const file of sourceFiles(join(REPO, 'apps/ui/.storybook'))) {
        assert.ok(hashed.get(id).has(file), relative(REPO, file));
      }
      assert.ok(covers(id, 'apps/ui/electron.vite.config.ts'));
    });
  });

  describe('test:unit', () => {
    for (const file of ['vitest.base.ts', 'vitest.tmpdir.ts']) {
      it(`re-runs when ${file} changes`, () => {
        for (const id of tasksOf('test:unit')) {
          assert.ok(covers(id, file), `${id} does not hash ${file}`);
        }
      });
    }

    it('re-runs a workspace when its own vitest config changes', () => {
      for (const id of tasksOf('test:unit')) {
        const { directory } = tasks.get(id);
        assert.ok(
          covers(id, `${directory}/vitest.config.ts`),
          `${id} does not hash its vitest.config.ts`,
        );
      }
    });

    it('hashes every file outside its workspace that one of its specs names by a relative path', () => {
      const literal = /['"`]((?:\.\.\/)+[^'"`\n]*\.[a-z]+)['"`]/g;
      const unhashed = [];
      for (const id of tasksOf('test:unit')) {
        const { directory } = tasks.get(id);
        const own = join(REPO, directory) + sep;
        for (const spec of sourceFiles(join(REPO, directory))) {
          if (!/\.spec\.tsx?$/.test(spec)) {
            continue;
          }
          for (const [, path] of readFileSync(spec, 'utf8').matchAll(literal)) {
            const read = resolve(dirname(spec), path);
            if (
              read.startsWith(own) ||
              read.includes(`${sep}node_modules${sep}`) ||
              !existsSync(read)
            ) {
              continue;
            }
            if (!hashed.get(id).has(read)) {
              unhashed.push(
                `${relative(REPO, spec)} reads ${relative(REPO, read)}`,
              );
            }
          }
        }
      }
      assert.deepEqual(unhashed, []);
    });
  });
});
