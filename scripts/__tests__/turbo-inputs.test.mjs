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
const ESLINT_CONFIG = /^eslint\.config\.[cm]?[jt]s$/;
const FORMAT_CONFIG =
  /^(\.prettierrc(\..+)?|\.prettierignore|prettier\.config\.[cm]?[jt]s|\.editorconfig)$/;
const VITEST_CONFIG = /^vitest\..+\.[cm]?[jt]s$/;
const BUNDLER_CONFIG = /^((electron\.vite|vite)\.config\.[cm]?[jt]s|\.swcrc)$/;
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

const RESOLVED = ['.ts', '.mts', '.tsx', '.js', '.mjs', '.cjs', '.json'];
const SOURCE = /\.[cm]?[jt]sx?$/;

const fileNamed = (base) =>
  [
    base,
    ...RESOLVED.map((ext) => base + ext),
    ...RESOLVED.map((ext) => join(base, `index${ext}`)),
  ].find((candidate) => existsSync(candidate) && statSync(candidate).isFile());

/** Each string literal of a config that names a file beside it or in the workspace, such as a setup file. */
const stringsNamingFiles = (source, file, workspace) => {
  const found = [];
  const visit = (node) => {
    if (ts.isStringLiteral(node) && /^[\w@.\-/]+\.[a-z]+$/.test(node.text)) {
      for (const base of [dirname(file), workspace]) {
        const path = resolve(base, node.text);
        if (existsSync(path) && statSync(path).isFile()) {
          found.push(path);
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
};

/** The local files a config or script imports, requires or points at with join and resolve. */
const filesBehind = (file, workspace) => {
  const source = ts.createSourceFile(
    file,
    readFileSync(file, 'utf8'),
    ts.ScriptTarget.Latest,
    true,
  );
  const specifiers = [];
  const visit = (node) => {
    if (
      (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) &&
      node.moduleSpecifier &&
      ts.isStringLiteral(node.moduleSpecifier)
    ) {
      specifiers.push(node.moduleSpecifier.text);
    } else if (
      ts.isCallExpression(node) &&
      ((ts.isIdentifier(node.expression) &&
        node.expression.text === 'require') ||
        node.expression.kind === ts.SyntaxKind.ImportKeyword) &&
      node.arguments[0] &&
      ts.isStringLiteral(node.arguments[0])
    ) {
      specifiers.push(node.arguments[0].text);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return [
    ...specifiers
      .filter((specifier) => specifier.startsWith('.'))
      .map((specifier) => fileNamed(resolve(dirname(file), specifier))),
    ...rootedPaths(file, workspace).filter((path) => statSync(path).isFile()),
    ...stringsNamingFiles(source, file, workspace),
  ].filter(Boolean);
};

/**
 * Each tracked file reached from `files` through what they import or point at,
 * themselves included. A source tree is not followed: `src/**` is hashed whole.
 */
const withWhatTheyRead = (files, workspace, tracked) => {
  const seen = new Set();
  const queue = [...files];
  while (queue.length > 0) {
    const file = queue.pop();
    if (
      seen.has(file) ||
      !tracked.includes(file) ||
      relative(REPO, file).split(sep).includes('src')
    ) {
      continue;
    }
    seen.add(file);
    if (SOURCE.test(file)) {
      queue.push(...filesBehind(file, workspace));
    }
  }
  return [...seen];
};

const namedIn = (dir, pattern) =>
  readdirSync(dir)
    .filter((name) => pattern.test(name))
    .map((name) => join(dir, name));

/** The folder ESLint takes its config from: the nearest one up from the workspace. */
const nearestEslintConfigs = (workspace) => {
  for (let dir = workspace; ; dir = dirname(dir)) {
    const found = namedIn(dir, ESLINT_CONFIG);
    if (found.length > 0 || dir === REPO) {
      return found;
    }
  }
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

  describe('the files the tools of a task read', () => {
    const missing = (id, files) =>
      files
        .filter(
          (file) =>
            !hashed.get(id).has(file) &&
            !globalFiles.includes(relative(REPO, file)),
        )
        .map((file) => `${id} does not hash ${relative(REPO, file)}`);
    const workspaceOf = (id) => join(REPO, tasks.get(id).directory);

    it('hashes the lint, format and editor config of the workspace and of the root, however it is named, and what it imports', () => {
      const unhashed = [];
      for (const id of tasksOf('lint')) {
        const workspace = workspaceOf(id);
        const configs = [
          ...namedIn(workspace, ESLINT_CONFIG),
          ...namedIn(workspace, FORMAT_CONFIG),
          ...nearestEslintConfigs(workspace),
          ...namedIn(REPO, ESLINT_CONFIG),
          ...namedIn(REPO, FORMAT_CONFIG),
        ];
        assert.ok(configs.length > 0, id);
        unhashed.push(
          ...missing(id, withWhatTheyRead(configs, workspace, tracked)),
        );
      }
      assert.deepEqual([...new Set(unhashed)], []);
    });

    it('hashes the vitest config of the workspace, whatever it is named, and what it imports or points at', () => {
      const unhashed = [];
      for (const id of tasksOf('test:unit')) {
        const workspace = workspaceOf(id);
        const configs = namedIn(workspace, VITEST_CONFIG);
        assert.ok(configs.length > 0, id);
        unhashed.push(
          ...missing(id, withWhatTheyRead(configs, workspace, tracked)),
        );
      }
      assert.deepEqual([...new Set(unhashed)], []);
    });

    it('hashes the bundler config of the workspace and what it imports, in the tasks that build or type-check it', () => {
      const unhashed = [];
      for (const id of [...tasksOf('build'), ...tasksOf('check-types')]) {
        const workspace = workspaceOf(id);
        unhashed.push(
          ...missing(
            id,
            withWhatTheyRead(
              namedIn(workspace, BUNDLER_CONFIG),
              workspace,
              tracked,
            ),
          ),
        );
      }
      assert.deepEqual([...new Set(unhashed)], []);
    });

    it('hashes every file and folder the script of the task names', () => {
      const unhashed = [];
      for (const task of tasks.values()) {
        if (
          !['build', 'check-types', 'lint', 'test:unit'].includes(task.task)
        ) {
          continue;
        }
        const workspace = join(REPO, task.directory);
        const script = JSON.parse(
          readFileSync(join(workspace, 'package.json'), 'utf8'),
        ).scripts[task.task];
        const words = script
          .split(/\s+/)
          .filter((word) => !/^-|[=*'"]/.test(word));
        for (const word of words.slice(words[0] === 'pnpm' ? 2 : 1)) {
          if (word === task.task) {
            continue;
          }
          const path = resolve(workspace, word);
          if (
            path.includes(`${sep}node_modules${sep}`) ||
            !existsSync(path) ||
            globalFiles.includes(relative(REPO, path))
          ) {
            continue;
          }
          const files = statSync(path).isDirectory()
            ? tracked.filter((file) => file.startsWith(path + sep))
            : [path];
          unhashed.push(...missing(task.taskId, files));
        }
      }
      assert.deepEqual([...new Set(unhashed)], []);
    });
  });

  describe('lint', () => {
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
