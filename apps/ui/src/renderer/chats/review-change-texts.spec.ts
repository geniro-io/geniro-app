import { describe, expect, it, onTestFinished, vi } from 'vitest';

import type { ChangeText, ChangeTextRequest } from '../../shared/contracts';
import { folderHostOf } from '../folder-host';
import { ChangeTexts, type TextedFile } from './review-change-texts';

const version = (hash: string): TextedFile => ({
  key: 'src/a.ts',
  folder: '/repo',
  change: {
    path: 'src/a.ts',
    status: 'modified',
    oldPath: null,
    added: 1,
    removed: 0,
    hash,
  },
});

describe('ChangeTexts', () => {
  it('asks the machine that holds the folder, never this computer', async () => {
    const here = vi.fn();
    const callMachine = vi.fn(async () => [
      { path: 'src/a.ts', status: 'modified', diff: 'of the server' },
    ]);
    vi.stubGlobal('window', { geniro: { getChangeTexts: here, callMachine } });
    onTestFinished(() => {
      vi.unstubAllGlobals();
    });
    const texts = new ChangeTexts(
      'run-1',
      vi.fn(),
      folderHostOf({ id: 'dev' }),
    );

    expect(await texts.textOf(version('one'))).toBe('of the server');
    expect(callMachine).toHaveBeenCalledExactlyOnceWith(
      'dev',
      'getChangeTexts',
      [
        {
          runId: 'run-1',
          folder: '/repo',
          files: [{ path: 'src/a.ts', status: 'modified', hash: 'one' }],
        },
      ],
    );
    expect(here).not.toHaveBeenCalled();
  });

  it('lets a late answer about an earlier version change nothing of the newest one', async () => {
    const answers: ((text: Partial<ChangeText>) => void)[] = [];
    const getChangeTexts = vi.fn(
      ({ files: [file] }: ChangeTextRequest) =>
        new Promise<ChangeText[]>((resolve) => {
          answers.push((text) =>
            resolve([
              { path: file!.path, status: file!.status, ...text } as ChangeText,
            ]),
          );
        }),
    );
    vi.stubGlobal('window', { geniro: { getChangeTexts } });
    try {
      const relist = vi.fn(async () => undefined);
      const texts = new ChangeTexts('run-1', relist);
      const early = texts.want(version('one'));
      await Promise.resolve();
      const late = texts.want(version('two'));
      await Promise.resolve();
      expect(getChangeTexts).toHaveBeenCalledTimes(2);

      answers[1]!({ diff: 'the second' });
      await late;
      answers[0]!({ unread: 'changed' });
      await early;

      expect(texts.entry(version('two')).text).toEqual({
        hash: 'two',
        diff: 'the second',
      });
      expect(relist).not.toHaveBeenCalled();
      expect(getChangeTexts).toHaveBeenCalledTimes(2);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
