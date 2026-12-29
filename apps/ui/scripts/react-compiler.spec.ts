import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

import { compileReactFile, REACT_COMPILER_SOURCES } from './react-compiler.ts';

const UI = resolve(import.meta.dirname, '..');

const filesOf = (source: string): string[] =>
  statSync(join(UI, source)).isDirectory()
    ? readdirSync(join(UI, source)).map((name) => join(UI, source, name))
    : [join(UI, source)];

describe('the React Compiler on the big screens', () => {
  it.each(REACT_COMPILER_SOURCES)('compiles all of %s', (source) => {
    const files = filesOf(source).filter((file) => /\.tsx?$/.test(file));
    const skipped = files.flatMap((file) =>
      compileReactFile(file, readFileSync(file, 'utf8')).skipped.map(
        (reason) => `${file.slice(UI.length + 1)}: ${reason}`,
      ),
    );

    expect(files).not.toEqual([]);
    expect(skipped).toEqual([]);
  });

  it('names a component it leaves as written', () => {
    const { code, skipped } = compileReactFile(
      'Clock.tsx',
      `import { useRef } from 'react';
       export function Clock() {
         const drawn = useRef(0);
         drawn.current += 1;
         return <b>{drawn.current}</b>;
       }`,
    );

    expect(skipped).not.toEqual([]);
    expect(code).not.toContain('react/compiler-runtime');
  });
});
