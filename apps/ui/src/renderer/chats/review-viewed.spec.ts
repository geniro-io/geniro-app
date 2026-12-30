// @vitest-environment jsdom
import { act, createElement } from 'react';
import { afterEach, expect, it } from 'vitest';

import { mountRoots } from '../__tests__/mount-into-document';
import {
  useViewedFiles,
  VIEWED_FILES_KEPT,
  viewedKeyOf,
} from './review-viewed';
import { forgetThread } from './thread-ui-memory';

const openRoot = mountRoots();
afterEach(() => localStorage.clear());

function open(runId: string): ReturnType<typeof useViewedFiles> {
  let marks: ReturnType<typeof useViewedFiles> | null = null;
  function Probe(): null {
    marks = useViewedFiles(runId);
    return null;
  }
  act(() => openRoot().root.render(createElement(Probe)));
  return marks!;
}

it('forgets the marks of the thread reviewed longest ago once a device holds too many, and never the one being written', () => {
  const lines = Array.from(
    { length: VIEWED_FILES_KEPT },
    (_, at) => `${viewedKeyOf(`file-${at}`)} hash${at}`,
  ).join('\n');
  const threads = ['oldest', 'second', 'third', 'fourth', 'fifth'];
  for (const id of threads) {
    localStorage.setItem(`geniro.reviewViewed.${id}`, lines);
  }
  localStorage.setItem('geniro.reviewViewedThreads', threads.join('\n'));

  const marks = open('new');
  act(() => marks.set(viewedKeyOf('a.ts'), 'h1'));

  expect(open('oldest').get(viewedKeyOf('file-1'))).toBeUndefined();
  expect(open('fifth').get(viewedKeyOf('file-1'))).toBe('hash1');
  expect(open('new').get(viewedKeyOf('a.ts'))).toBe('h1');
});

it('is gone with its thread', () => {
  const marks = open('run');
  act(() => marks.set(viewedKeyOf('a.ts'), 'h1'));
  act(() => forgetThread('run'));

  expect(open('run').get(viewedKeyOf('a.ts'))).toBeUndefined();
  expect(JSON.stringify(localStorage)).not.toContain('run');
});
