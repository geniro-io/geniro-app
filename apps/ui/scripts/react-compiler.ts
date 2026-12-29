import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

import { transformSync } from 'oxc-transform-react';
import { parseAst, type Plugin } from 'vite';

/** The files the React Compiler takes, as parts of their paths: the Chats, Teams and App screens and the parts split out of them. */
export const REACT_COMPILER_SOURCES = [
  'src/renderer/App.tsx',
  'src/renderer/app/',
  'src/renderer/chats/Chats.tsx',
  'src/renderer/chats/screen/',
  'src/renderer/teams/Teams.tsx',
  'src/renderer/teams/screen/',
];

const isCompiled = (file: string): boolean =>
  /(?<!\.spec)\.tsx?$/.test(file) &&
  REACT_COMPILER_SOURCES.some((part) => file.includes(part));

/** Every file under `ui` that one of the sources covers, folders inside it included. */
export function compiledFilesOf(ui: string, source: string): string[] {
  const path = join(ui, source);
  const files = statSync(path).isDirectory()
    ? readdirSync(path, { recursive: true, encoding: 'utf8' }).map((name) =>
        join(path, name),
      )
    : [path];
  return files.filter(isCompiled);
}

/** `all` also takes a hook the build passes over for calling no other hook. */
type CompilationMode = 'infer' | 'all';

function transformReact(
  file: string,
  code: string,
  compilationMode: CompilationMode,
) {
  return transformSync(file, code, {
    jsx: { runtime: 'automatic' },
    reactCompiler: {
      outputMode: 'client',
      reportDiagnostics: true,
      compilationMode,
    },
    sourcemap: true,
  });
}

const COMPONENT_OR_HOOK = /^(use[A-Z]|[A-Z]\w*[a-z])/;
const MEMO_CACHE = /\b_c\d*\(/;
const OPT_OUT = /['"]use no (memo|forget)['"]/;

/** The components and hooks at the top of a module, each with whether the compiler gave it a cache. */
function cachedByName(code: string): Map<string, boolean> {
  const cached = new Map<string, boolean>();
  for (const statement of parseAst(code).body) {
    const declared =
      (statement.type === 'ExportNamedDeclaration' ||
        statement.type === 'ExportDefaultDeclaration') &&
      statement.declaration
        ? statement.declaration
        : statement;
    const named =
      declared.type === 'FunctionDeclaration'
        ? [declared]
        : declared.type === 'VariableDeclaration'
          ? declared.declarations
          : [];
    for (const { id, start, end } of named) {
      if (id?.type === 'Identifier' && COMPONENT_OR_HOOK.test(id.name)) {
        cached.set(id.name, MEMO_CACHE.test(code.slice(start, end)));
      }
    }
  }
  return cached;
}

/** Each component and hook of one file the build leaves as written, and why. */
export function skippedIn(file: string, code: string): string[] {
  const built = transformReact(file, code, 'infer');
  const refused = built.errors.map(({ message, codeframe }) =>
    codeframe ? `${message}\n${codeframe}` : message,
  );
  const inBuild = cachedByName(built.code);
  const passedOver = [...cachedByName(transformReact(file, code, 'all').code)]
    .filter(([name, cached]) => cached && inBuild.get(name) !== true)
    .map(
      ([name]) =>
        `${name} is passed over: a hook that calls no other hook needs 'use memo'`,
    );
  return [
    ...refused,
    ...passedOver,
    ...(OPT_OUT.test(code) ? ['a function here opts out'] : []),
  ];
}

/** What the build leaves uncompiled under one of the sources. */
export function skippedUnder(ui: string, source: string): string[] {
  return compiledFilesOf(ui, source).flatMap((file) =>
    skippedIn(file, readFileSync(file, 'utf8')).map(
      (reason) => `${relative(ui, file)}: ${reason}`,
    ),
  );
}

/** Runs the specs on the compiled screens, the code the app ships. */
export function reactCompilerForSpecs(): Plugin {
  return {
    name: 'geniro:react-compiler-for-specs',
    enforce: 'pre',
    transform(code, id) {
      const file = id.split('?')[0]!;
      if (!isCompiled(file)) {
        return null;
      }
      const { code: compiled, map } = transformReact(file, code, 'infer');
      return { code: compiled, map };
    },
  };
}
