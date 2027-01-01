// @vitest-environment jsdom
import { act } from 'react';
import type { Root } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';

import { isBusyButton, unsettled } from '../__tests__/busy-button';
import { mountRoots } from '../__tests__/mount-into-document';
import { typedWordsIn, wordsHolderOf } from '../components/overlay-closers';
import {
  ReviewCommentEditor,
  ReviewCommentThread,
} from './review-comment-thread';
import { ReviewThreadContext } from './review-memory';
import type { ReviewComment } from './use-review-comments';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;

const openRoot = mountRoots();

function typeInto(field: HTMLTextAreaElement, value: string): void {
  act(() => {
    Object.getOwnPropertyDescriptor(
      HTMLTextAreaElement.prototype,
      'value',
    )?.set?.call(field, value);
    field.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

const DRAFT: ReviewComment = {
  id: 'c1',
  number: 1,
  folder: '/repo',
  path: 'src/a.ts',
  pullRequest: null,
  side: 'new',
  startLine: 4,
  endLine: 4,
  context: null,
  quote: 'const a = 1;',
  body: 'Extract this.',
  status: 'draft',
  sentSeq: null,
  sentAt: null,
  agentStatus: null,
  agentReply: null,
  agentRepliedAt: null,
  agentMemberId: null,
  createdAt: '2026-11-24T10:00:00.000Z',
  updatedAt: '2026-11-24T10:00:00.000Z',
};

describe('ReviewCommentThread edit field and the keyboard', () => {
  const button = (text: string): HTMLButtonElement =>
    [...document.querySelectorAll('button')].find(
      (one) => one.textContent === text,
    )!;

  async function open(): Promise<void> {
    ({ root } = openRoot());
    await act(async () => {
      root!.render(
        <ReviewCommentThread
          comment={DRAFT}
          outdated={false}
          onEdit={vi.fn(async () => undefined)}
          onDelete={vi.fn(async () => undefined)}
          onStatus={vi.fn(async () => undefined)}
        />,
      );
    });
    button('Edit').focus();
    await act(async () => button('Edit').click());
  }

  const field = (): HTMLTextAreaElement =>
    document.querySelector<HTMLTextAreaElement>(
      'textarea[aria-label="Review comment"]',
    )!;

  it('gives the keyboard back to Edit after Escape', async () => {
    await open();
    expect(document.activeElement).toBe(field());

    await act(async () => {
      field().dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
      );
    });

    expect(document.activeElement).toBe(button('Edit'));
  });

  it('gives the keyboard back to Edit after Cancel and after a save', async () => {
    await open();
    button('Cancel').focus();
    await act(async () => button('Cancel').click());
    expect(document.activeElement).toBe(button('Edit'));

    await act(async () => button('Edit').click());
    button('Add to review').focus();
    await act(async () => button('Add to review').click());
    expect(document.activeElement).toBe(button('Edit'));
  });
});

describe('ReviewCommentEditor', () => {
  it.each([
    ['run-1', 'kept'],
    [null, 'lost'],
  ])(
    'holds a typed comment as %s’s review keeps it: %s',
    async (runId, held) => {
      ({ root } = openRoot());
      await act(async () => {
        root!.render(
          <ReviewThreadContext.Provider value={runId}>
            <ReviewCommentEditor
              heading="Line 4"
              draftKey="src/a.ts:4"
              onSubmit={async () => undefined}
              onCancel={() => undefined}
            />
          </ReviewThreadContext.Provider>,
        );
      });
      const field = document.querySelector<HTMLTextAreaElement>(
        'textarea[aria-label="Review comment"]',
      )!;
      typeInto(field, 'Rename this.');

      expect(typedWordsIn([wordsHolderOf(field, document.body)])).toBe(held);
    },
  );

  it('spins on Add to review, keeping its label and its focus, while the comment is being added', async () => {
    const pending = unsettled();
    const onSubmit = vi.fn(() => pending.promise);
    ({ root } = openRoot());
    await act(async () => {
      root!.render(
        <ReviewCommentEditor
          heading="Line 4"
          onSubmit={onSubmit}
          onCancel={() => undefined}
        />,
      );
    });
    typeInto(
      document.querySelector<HTMLTextAreaElement>(
        'textarea[aria-label="Review comment"]',
      )!,
      'Rename this.',
    );
    const add = [...document.querySelectorAll('button')].find(
      (button) => button.textContent === 'Add to review',
    )!;
    add.focus();

    await act(async () => add.click());

    expect(isBusyButton(add)).toBe(true);
    expect(add.textContent).toBe('Add to review');
    expect(document.activeElement).toBe(add);
    await act(async () => add.click());
    expect(onSubmit).toHaveBeenCalledTimes(1);
    await act(async () => pending.settle(undefined));
  });
});
