// @vitest-environment jsdom
import { act } from 'react';
import type { Root } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';

import { mountRoots } from '../__tests__/mount-into-document';
import {
  OpenReviewCommentContext,
  ReviewMessageCard,
} from './review-message-card';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let container: HTMLDivElement | null = null;

const openRoot = mountRoots();

const REVIEW = {
  note: 'Please look at both.',
  comments: [
    {
      number: 1,
      folder: '/work/shop',
      path: 'src/a.ts',
      side: 'new' as const,
      startLine: 12,
      endLine: 12,
      quote: 'const total = 0;',
      body: 'Extract the sum.',
    },
    {
      number: 2,
      folder: '/work/shop',
      path: 'src/b.ts',
      side: 'file' as const,
      startLine: null,
      endLine: null,
      quote: '',
      body: 'Split this file.',
    },
  ],
};

async function mount(open: ((number: number) => void) | null): Promise<void> {
  ({ root, container } = openRoot());
  await act(async () => {
    root!.render(
      <OpenReviewCommentContext.Provider value={open}>
        <ReviewMessageCard review={REVIEW} />
      </OpenReviewCommentContext.Provider>,
    );
  });
}

describe('ReviewMessageCard', () => {
  it('opens the review screen at the comment pressed', async () => {
    const open = vi.fn();
    await mount(open);

    const buttons = [...container!.querySelectorAll('button')].filter(
      (button) => button.textContent === 'Open in review',
    );
    await act(async () => {
      buttons[1]!.click();
    });

    expect(open).toHaveBeenCalledWith(2);
  });
});
