import { describe, expect, it } from 'vitest';

import {
  DICTATION_WORD_MAX_CHARS,
  DICTATION_WORDS_MAX,
} from '../../shared/dictation';
import { wordsToHear } from './names-around';

describe('the words the model is told to spell', () => {
  it('are the user’s own, then the project, the branch, the members and the files by name', () => {
    expect(
      wordsToHear(['pnpm full-check'], {
        project: 'Geniro',
        branch: 'feat/voice',
        members: ['Doctor Strange'],
        files: ['apps/daemon/src/transcriber.ts', 'README.md'],
      }),
    ).toEqual([
      'pnpm full-check',
      'Geniro',
      'feat/voice',
      'Doctor Strange',
      'transcriber.ts',
      'README.md',
    ]);
    expect(wordsToHear([], { project: null })).toEqual([]);
  });

  it('name each thing once, in the user’s spelling', () => {
    expect(
      wordsToHear(['GENIRO'], {
        project: 'Geniro',
        files: ['a/x.ts', 'b/X.ts'],
      }),
    ).toEqual(['GENIRO', 'x.ts']);
  });

  it('are no more than one hint holds, the user’s own all kept', () => {
    const own = Array.from(
      { length: DICTATION_WORDS_MAX - 1 },
      (_, i) => `w${i}`,
    );
    expect(wordsToHear(own, { project: 'Geniro', branch: 'main' })).toEqual([
      ...own,
      'Geniro',
    ]);
  });

  it('leave out what is too long, and a branch named by an id', () => {
    expect(
      wordsToHear([], {
        project: 'x'.repeat(DICTATION_WORD_MAX_CHARS + 1),
        branch: 'geniro/task-64e15d8c-00a0-4cb9-aba7-59266bd5e17e',
        members: ['x'.repeat(DICTATION_WORD_MAX_CHARS)],
      }),
    ).toEqual(['x'.repeat(DICTATION_WORD_MAX_CHARS)]);
  });
});
