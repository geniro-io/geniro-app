import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

import {
  compiledFilesOf,
  REACT_COMPILER_SOURCES,
  skippedIn,
  skippedUnder,
} from './react-compiler.ts';

const UI = resolve(import.meta.dirname, '..');
const TEAM_ISSUES = 'src/renderer/teams/screen/use-team-issues.tsx';

const teamIssues = (from: string | RegExp, to: string): string[] => {
  const code = readFileSync(join(UI, TEAM_ISSUES), 'utf8');
  const changed = code.replace(from, to);
  expect(changed).not.toBe(code);
  return skippedIn(TEAM_ISSUES, changed);
};

describe('the React Compiler on the big screens', () => {
  it.each(REACT_COMPILER_SOURCES)('compiles all of %s', (source) => {
    expect(compiledFilesOf(UI, source)).not.toEqual([]);
    expect(skippedUnder(UI, source)).toEqual([]);
  });

  it('names a component the compiler refuses', () => {
    const skipped = skippedIn(
      'Clock.tsx',
      `import { useRef } from 'react';
       export function Clock() {
         const drawn = useRef(0);
         drawn.current += 1;
         return <b>{drawn.current}</b>;
       }`,
    );

    expect(skipped).not.toEqual([]);
  });

  it('names a hook the compiler passes over in silence', () => {
    expect(teamIssues(/\n +'use memo';\n/, '')).toEqual([
      expect.stringContaining('useTeamIssues is passed over'),
    ]);
  });

  it('names a file with a function that opts out', () => {
    expect(teamIssues("'use memo'", "'use no memo'")).toEqual([
      'a function here opts out',
    ]);
  });
});
