import { transformSync } from 'oxc-transform-react';
import type { Plugin } from 'vite';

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

/** What the compiler made of one file, and each function it left as written. */
export function compileReactFile(file: string, code: string) {
  const result = transformSync(file, code, {
    jsx: { runtime: 'automatic' },
    reactCompiler: {
      outputMode: 'client',
      reportDiagnostics: true,
    },
    sourcemap: true,
  });
  const skipped = result.errors.map(({ message, codeframe }) =>
    codeframe ? `${message}\n${codeframe}` : message,
  );
  return { code: result.code, map: result.map, skipped };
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
      const { code: compiled, map } = compileReactFile(file, code);
      return { code: compiled, map };
    },
  };
}
