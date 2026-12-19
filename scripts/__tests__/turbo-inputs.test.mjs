import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { before, describe, it } from 'node:test';

import ts from 'typescript';

const REPO = join(import.meta.dirname, '..', '..');
const TURBO = join(REPO, 'node_modules', '.bin', 'turbo');
const TASKS = ['build', 'build-storybook', 'check-types', 'lint', 'test:unit'];
const DIRECTORY_READERS = new Set([
  'readdirSync',
  'readdir',
  'cpSync',
  'opendirSync',
  'globSync',
]);
const SPEC = /\.(spec|test)\.tsx?$/;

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

const trackedFiles = () =>
  execFileSync(
    'git',
    ['ls-files', '--cached', '--others', '--exclude-standard'],
    {
      cwd: REPO,
      encoding: 'utf8',
      maxBuffer: 1 << 28,
    },
  )
    .split('\n')
    .filter(Boolean)
    .map((file) => join(REPO, file));

/**
 * Every absolute path a spec builds from `__dirname`, `import.meta.dirname` or
 * `process.cwd()` with `join` and `resolve`, following the constants it keeps
 * them in. A path built from a temp folder is not rooted, so a spec writing a
 * fixture named like a repository file is not mistaken for one reading it.
 */
const rootedPaths = (spec, workspace) => {
  const text = readFileSync(spec, 'utf8');
  if (
    !/\b(join|resolve)\(/.test(text) ||
    !/__dirname|import\.meta\.dirname|process\.cwd\(\)/.test(text)
  ) {
    return [];
  }
  const source = ts.createSourceFile(spec, text, ts.ScriptTarget.Latest, true);
  const constants = new Map();
  const found = new Set();
  const directoriesRead = new Set();
  const nameOf = (call) =>
    ts.isIdentifier(call.expression)
      ? call.expression.text
      : ts.isPropertyAccessExpression(call.expression)
        ? call.expression.name.text
        : '';
  const evaluate = (node, depth = 0) => {
    if (depth > 8) {
      return null;
    }
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
      return node.text;
    }
    if (
      ts.isParenthesizedExpression(node) ||
      ts.isAsExpression(node) ||
      ts.isNonNullExpression(node)
    ) {
      return evaluate(node.expression, depth + 1);
    }
    if (ts.isIdentifier(node)) {
      if (node.text === '__dirname') {
        return dirname(spec);
      }
      const init = constants.get(node.text);
      return init ? evaluate(init, depth + 1) : null;
    }
    if (
      ts.isPropertyAccessExpression(node) &&
      node.getText(source) === 'import.meta.dirname'
    ) {
      return dirname(spec);
    }
    if (ts.isCallExpression(node)) {
      const name = nameOf(node);
      if (name === 'cwd' && node.getText(source) === 'process.cwd()') {
        return workspace;
      }
      if (name === 'join' || name === 'resolve') {
        const parts = node.arguments.map((arg) => evaluate(arg, depth + 1));
        if (parts.length === 0 || parts.some((part) => part === null)) {
          return null;
        }
        return name === 'join' ? join(...parts) : resolve(...parts);
      }
    }
    return null;
  };
  const visit = (node) => {
    if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.initializer
    ) {
      constants.set(node.name.text, node.initializer);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  const collect = (node) => {
    if (ts.isCallExpression(node)) {
      const name = nameOf(node);
      const path = ['join', 'resolve'].includes(name)
        ? evaluate(node)
        : DIRECTORY_READERS.has(name) && node.arguments[0]
          ? evaluate(node.arguments[0])
          : null;
      if (path !== null && isAbsolute(path)) {
        found.add(path);
        if (DIRECTORY_READERS.has(name)) {
          directoriesRead.add(path);
        }
      }
    }
    ts.forEachChild(node, collect);
  };
  collect(source);
  return [...found].filter(
    (path) =>
      existsSync(path) &&
      (statSync(path).isFile() || directoriesRead.has(path)),
  );
};

describe('what a cached turbo task hashes', () => {
  const hashed = new Map();
  const tasks = new Map();

  let globalFiles = [];
  let tracked = [];

  before(() => {
    const dry = dryRun();
    globalFiles = Object.keys(dry.globalCacheInputs.files);
    tracked = trackedFiles();
    for (const task of dry.tasks) {
      if (task.command === '<NONEXISTENT>') {
        continue;
      }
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
  const hashesAll = (id, path) => {
    const files = tracked.filter(
      (file) => file === path || file.startsWith(path + sep),
    );
    return files.filter((file) => !hashed.get(id).has(file));
  };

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

  describe('the config files a workspace keeps beside its source', () => {
    const inWorkspace = (name, tasksNamed) =>
      [...tasks.values()].filter(
        (task) =>
          tasksNamed.includes(task.task) &&
          existsSync(join(REPO, task.directory, name)),
      );

    it('hashes every tsconfig of a workspace in each of its build, type-check, lint and test tasks', () => {
      const unhashed = [];
      for (const task of tasks.values()) {
        if (
          !['build', 'check-types', 'lint', 'test:unit'].includes(task.task)
        ) {
          continue;
        }
        for (const name of readdirSync(join(REPO, task.directory))) {
          if (
            /^tsconfig.*\.json$/.test(name) &&
            !covers(task.taskId, `${task.directory}/${name}`)
          ) {
            unhashed.push(`${task.taskId} does not hash ${name}`);
          }
        }
      }
      assert.deepEqual(unhashed, []);
    });

    it('hashes every tsconfig of the root for every task', () => {
      for (const name of readdirSync(REPO)) {
        if (/^tsconfig.*\.json$/.test(name)) {
          assert.ok(
            globalFiles.includes(name),
            `${name} is not a global input`,
          );
        }
      }
    });

    it('hashes the whole .storybook folder in each task that type-checks, lints, tests or builds the catalog', () => {
      const unhashed = [];
      const owners = inWorkspace('.storybook', [
        'build-storybook',
        'check-types',
        'lint',
        'test:unit',
      ]);
      assert.ok(owners.length >= 4);
      for (const task of owners) {
        for (const file of hashesAll(
          task.taskId,
          join(REPO, task.directory, '.storybook'),
        )) {
          unhashed.push(`${task.taskId} does not hash ${relative(REPO, file)}`);
        }
      }
      assert.deepEqual(unhashed, []);
    });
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

    it('hashes every file outside its own src folder that one of its specs names by a relative path', () => {
      const literal = /['"`]((?:\.\.\/)+[^'"`\n]*\.[a-z]+)['"`]/g;
      const unhashed = [];
      for (const id of tasksOf('test:unit')) {
        const { directory } = tasks.get(id);
        const own = join(REPO, directory, 'src') + sep;
        for (const spec of tracked.filter(
          (file) =>
            file.startsWith(join(REPO, directory) + sep) && SPEC.test(file),
        )) {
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

    it('hashes every file or folder a spec reaches by joining onto __dirname or the working folder', () => {
      const unhashed = [];
      for (const id of tasksOf('test:unit')) {
        const { directory } = tasks.get(id);
        const workspace = join(REPO, directory);
        for (const spec of tracked.filter(
          (file) => file.startsWith(workspace + sep) && SPEC.test(file),
        )) {
          for (const path of rootedPaths(spec, workspace)) {
            const reachesUp =
              workspace.startsWith(path + sep) || workspace === path;
            if (
              reachesUp ||
              path.startsWith(join(workspace, 'src') + sep) ||
              path.includes(`${sep}node_modules${sep}`) ||
              !tracked.some(
                (file) => file === path || file.startsWith(path + sep),
              )
            ) {
              continue;
            }
            for (const file of hashesAll(id, path)) {
              unhashed.push(
                `${relative(REPO, spec)} reads ${relative(REPO, file)}`,
              );
            }
          }
        }
      }
      assert.deepEqual([...new Set(unhashed)], []);
    });
  });
});
