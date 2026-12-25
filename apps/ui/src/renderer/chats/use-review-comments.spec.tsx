// @vitest-environment jsdom
import { act } from 'react';
import type { Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { mountRoots } from '../__tests__/mount-into-document';
import type { RunStatusEvent } from '../daemon-client';
import { countComments } from './review-comments-mark';
import { forgetReviewSends } from './review-sends';
import { ACTION_RETRY_MS } from './use-chat-actions';
import {
  type ReviewComment,
  type ReviewCommentInput,
  type ReviewController,
  useReviewComments,
} from './use-review-comments';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

type Props = Parameters<typeof useReviewComments>[0];

const INPUT: ReviewCommentInput = {
  folder: '/repo',
  path: 'src/a.ts',
  pullRequest: null,
  side: 'new',
  startLine: 3,
  endLine: 3,
  quote: 'const a = 1;',
  body: 'x'.repeat(4001),
};

function refusal(status: number, body: object): Error {
  return new Error(
    `daemon POST /v1/chats/run-1/review-comments failed (${status}): ${JSON.stringify(body)}`,
  );
}

function chatApi(overrides: Partial<NonNullable<Props['api']>> = {}) {
  return {
    listReviewComments: vi.fn(async () => ({ comments: [] })),
    addReviewComment: vi.fn(async () => ({ comments: [] })),
    editReviewComment: vi.fn(async () => ({ comments: [] })),
    deleteReviewComment: vi.fn(async () => ({ comments: [] })),
    sendChatReview: vi.fn(async () => ({ seq: 9, sent: 1 })),
    ...overrides,
  };
}

const TEAMS: NonNullable<Props['teamApi']> = {
  sendTeamReview: vi.fn(async () => ({ seq: 9, sent: 1 })),
};

const statusListeners = new Set<(event: RunStatusEvent) => void>();
const EVENTS: NonNullable<Props['client']> = {
  onReviewCommentsChanged: () => () => undefined,
  onReconnect: () => () => undefined,
  onRunStatus: (listener) => {
    statusListeners.add(listener);
    return () => statusListeners.delete(listener);
  },
};

async function announce(event: RunStatusEvent): Promise<void> {
  await act(async () => {
    for (const listener of [...statusListeners]) {
      listener(event);
    }
  });
}

let root: Root | null = null;
let seen: ReviewController | null = null;

function Probe(props: Props): null {
  seen = useReviewComments(props);
  return null;
}

async function render(props: Props): Promise<void> {
  if (root === null) {
    root = openRoot(document.createElement('div')).root;
  }
  await act(async () => {
    root!.render(<Probe {...props} />);
  });
}

afterEach(() => {
  root = null;
  seen = null;
  forgetReviewSends();
  localStorage.clear();
  vi.useRealTimers();
});

const openRoot = mountRoots();

function comment(id: string, status: ReviewComment['status']): ReviewComment {
  return {
    id,
    number: 1,
    folder: '/repo',
    path: 'src/a.ts',
    pullRequest: null,
    side: 'new',
    startLine: 1,
    endLine: 1,
    quote: 'const a = 1;',
    body: 'Extract this.',
    status,
    sentSeq: status === 'sent' ? 7 : null,
    sentAt: status === 'sent' ? '2026-11-24T10:01:00.000Z' : null,
    agentStatus: null,
    agentReply: null,
    agentRepliedAt: null,
    agentMemberId: null,
    createdAt: '2026-11-24T10:00:00.000Z',
    updatedAt: '2026-11-24T10:00:00.000Z',
  };
}

describe('countComments', () => {
  it('counts the drafts and the sent ones apart, leaving the resolved out', () => {
    expect(
      countComments([
        comment('c1', 'draft'),
        comment('c2', 'sent'),
        comment('c3', 'draft'),
        comment('c4', 'resolved'),
      ]),
    ).toEqual({ drafts: 2, sent: 1 });
  });
});

describe('useReviewComments', () => {
  it('says why a comment was refused in words, never with the daemon’s envelope', async () => {
    const api = chatApi({
      addReviewComment: vi.fn(async () => {
        throw refusal(400, {
          code: 'REVIEW_COMMENT_TOO_LONG',
          message: 'the comment is too long — at most 4000 characters',
        });
      }),
    });
    await render({
      api,
      teamApi: TEAMS,
      client: EVENTS,
      runId: 'run-1',
      isTeam: false,
      agentWorking: false,
    });

    let thrown: unknown = null;
    await act(async () => {
      await seen!.add(INPUT).catch((err: unknown) => {
        thrown = err;
      });
    });

    expect((thrown as Error).message).toBe(
      'The comment is too long — at most 4000 characters',
    );
    expect(seen!.error).toBe(
      'The comment is too long — at most 4000 characters',
    );
  });

  it('never shows the text it sent back when the daemon refuses it as invalid', async () => {
    const api = chatApi({
      addReviewComment: vi.fn(async () => {
        throw refusal(403, {
          code: 'VALIDATION_ERROR',
          message: 'Validation exceptions',
          fields: [{ name: 'body', value: INPUT.body }],
        });
      }),
    });
    await render({
      api,
      teamApi: TEAMS,
      client: EVENTS,
      runId: 'run-1',
      isTeam: false,
      agentWorking: false,
    });

    let thrown: unknown = null;
    await act(async () => {
      await seen!.add(INPUT).catch((err: unknown) => {
        thrown = err;
      });
    });

    expect((thrown as Error).message).not.toContain('xxxx');
    expect((thrown as Error).message).not.toContain('{');
    expect(seen!.error).toBe((thrown as Error).message);
  });

  it('holds a review sent while the agent works, and sends it once the turn ends', async () => {
    const api = chatApi();
    const props: Props = {
      api,
      teamApi: TEAMS,
      client: EVENTS,
      runId: 'run-1',
      isTeam: false,
      agentWorking: true,
    };
    await render(props);

    await act(async () => {
      await seen!.send('please');
    });

    expect(api.sendChatReview).not.toHaveBeenCalled();
    expect(seen!.sending).toBe('waiting');

    await render({ ...props, agentWorking: false });
    await act(async () => {
      await new Promise((resolve) => {
        setTimeout(resolve, 0);
      });
    });

    expect(api.sendChatReview).toHaveBeenCalledTimes(1);
    expect(api.sendChatReview).toHaveBeenCalledWith({
      runId: 'run-1',
      sendReviewDto: { clientMessageId: expect.any(String), note: 'please' },
    });
    expect(seen!.sending).toBe('idle');
  });

  it('hides the request at the press for a review sent at once, and only once taken for one that waited', async () => {
    const hide = vi.fn();
    const restore = vi.fn();
    const replyTo = vi.fn(() => ({ hide, restore }));
    let take!: () => void;
    const api = chatApi({
      sendChatReview: vi.fn(
        () =>
          new Promise<{ seq: number; sent: number }>((resolve) => {
            take = () => resolve({ seq: 12, sent: 1 });
          }),
      ),
    });
    const props: Props = {
      api,
      teamApi: TEAMS,
      client: EVENTS,
      runId: 'run-1',
      isTeam: false,
      agentWorking: false,
      replyTo,
    };
    await render(props);

    await act(async () => {
      void seen!.send('now');
    });
    expect(hide).toHaveBeenCalledTimes(1);
    await act(async () => take());

    await render({ ...props, agentWorking: true });
    await act(async () => {
      await seen!.send('later');
    });
    hide.mockClear();
    await render({ ...props, agentWorking: false });
    await act(async () => {
      await new Promise((resolve) => {
        setTimeout(resolve, 0);
      });
    });
    expect(api.sendChatReview).toHaveBeenCalledTimes(2);
    expect(hide).not.toHaveBeenCalled();
    await act(async () => take());
    expect(hide).toHaveBeenCalledTimes(1);
    expect(restore).not.toHaveBeenCalled();
  });

  it('keeps a team review the run refused as busy, and sends it again with the same id', async () => {
    vi.useFakeTimers();
    const sendTeamReview = vi
      .fn()
      .mockRejectedValueOnce(
        refusal(409, { code: 'RUN_BUSY', message: 'a is in a turn' }),
      )
      .mockResolvedValueOnce({ seq: 12, sent: 1 });
    await render({
      api: chatApi(),
      teamApi: { sendTeamReview },
      client: EVENTS,
      runId: 'run-1',
      isTeam: true,
      agentWorking: false,
    });

    await act(async () => {
      await seen!.send(null);
    });

    expect(sendTeamReview).toHaveBeenCalledTimes(1);
    expect(seen!.sending).toBe('waiting');
    expect(seen!.error).toBeNull();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(ACTION_RETRY_MS);
    });

    expect(sendTeamReview).toHaveBeenCalledTimes(2);
    const ids = sendTeamReview.mock.calls.map(
      ([request]) =>
        (request as { sendReviewDto: { clientMessageId: string } })
          .sendReviewDto.clientMessageId,
    );
    expect(ids[1]).toBe(ids[0]);
    expect(seen!.sending).toBe('idle');
  });
});

describe('useReviewComments — sending the outdated drafts', () => {
  it('names the outdated drafts in the send, and leaves the field out when there are none', async () => {
    const api = chatApi();
    await render({
      api,
      teamApi: TEAMS,
      client: EVENTS,
      runId: 'run-1',
      isTeam: false,
      agentWorking: false,
    });

    await act(async () => {
      await seen!.send(null, ['c2']);
    });
    await act(async () => {
      await seen!.send('note');
    });

    const calls = vi.mocked(api.sendChatReview).mock.calls as unknown as [
      { sendReviewDto: Record<string, unknown> },
    ][];
    const dtos = calls.map(([request]) => request.sendReviewDto);
    expect(dtos[0]).toMatchObject({ note: null, outdated: ['c2'] });
    expect(dtos[1]).not.toHaveProperty('outdated');
  });
});

describe('useReviewComments — a review sent while another thread is read', () => {
  const sentTo = (
    api: ReturnType<typeof chatApi>,
  ): { runId: string; note: string | null }[] =>
    (
      vi.mocked(api.sendChatReview).mock.calls as unknown as [
        { runId: string; sendReviewDto: { note: string | null } },
      ][]
    ).map(([{ runId, sendReviewDto }]) => ({
      runId,
      note: sendReviewDto.note,
    }));
  const propsOf = (over: Partial<Props>): Props => ({
    api: chatApi(),
    teamApi: TEAMS,
    client: EVENTS,
    runId: 'run-A',
    isTeam: false,
    agentWorking: false,
    ...over,
  });
  const busy = (): Error =>
    refusal(409, { code: 'RUN_BUSY', message: 'a turn is running' });

  it('sends the waiting review to its own thread once that thread’s turn ends', async () => {
    vi.useFakeTimers();
    const api = chatApi();
    await render(propsOf({ api, agentWorking: true }));
    await act(async () => {
      seen!.note.set('note for A');
      await seen!.send('note for A');
    });

    await render(propsOf({ api, runId: 'run-B' }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(ACTION_RETRY_MS);
    });
    expect(seen!.sending).toBe('idle');
    expect(sentTo(api)).toEqual([]);

    await announce({ runId: 'run-A', status: 'completed' });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(sentTo(api)).toEqual([{ runId: 'run-A', note: 'note for A' }]);

    await render(propsOf({ api }));
    expect(seen!.sending).toBe('idle');
    expect(seen!.note.get()).toBe('');
  });

  it('keeps the typed note through a reload, until a review carrying it is taken', async () => {
    const api = chatApi();
    await render(propsOf({ api }));
    act(() => seen!.note.set('note for A'));

    forgetReviewSends();
    root = null;
    await render(propsOf({ api }));
    expect(seen!.note.get()).toBe('note for A');

    await act(async () => {
      await seen!.send(seen!.note.get());
    });
    forgetReviewSends();
    root = null;
    await render(propsOf({ api }));
    expect(seen!.note.get()).toBe('');
  });

  it('sends a review that was waiting for its turn after a reload, under the same id', async () => {
    const api = chatApi();
    await render(propsOf({ api, agentWorking: true }));
    await act(async () => {
      await seen!.send('note for A');
    });

    forgetReviewSends();
    root = null;
    await render(propsOf({ api }));
    await act(async () => {
      await new Promise((resolve) => {
        setTimeout(resolve, 0);
      });
    });

    expect(sentTo(api)).toHaveLength(1);
    expect(seen!.sending).toBe('idle');
  });

  it('does not send a review whose wait was cancelled, even after a reload', async () => {
    const api = chatApi();
    await render(propsOf({ api, agentWorking: true }));
    await act(async () => {
      await seen!.send('note for A');
    });
    await act(async () => seen!.cancelWaiting());

    forgetReviewSends();
    root = null;
    await render(propsOf({ api }));
    await act(async () => {
      await new Promise((resolve) => {
        setTimeout(resolve, 0);
      });
    });

    expect(sentTo(api)).toEqual([]);
  });

  it('still waits, note and all, when the thread is opened again before its turn ends', async () => {
    const api = chatApi();
    await render(propsOf({ api, agentWorking: true }));
    await act(async () => {
      await seen!.send('note for A');
    });
    await render(propsOf({ api, runId: 'run-B' }));
    await render(propsOf({ api, agentWorking: true }));

    expect(seen!.sending).toBe('waiting');
    expect(sentTo(api)).toEqual([]);
  });

  it('sends a review refused after the thread was left to that thread, never to the one open now', async () => {
    vi.useFakeTimers();
    let refuse!: () => void;
    const api = chatApi({
      sendChatReview: vi
        .fn()
        .mockImplementationOnce(
          () =>
            new Promise((_, reject) => {
              refuse = () => reject(busy());
            }),
        )
        .mockResolvedValue({ seq: 12, sent: 1 }),
    });
    await render(propsOf({ api }));
    await act(async () => {
      void seen!.send('note for A');
    });
    await render(propsOf({ api, runId: 'run-B' }));
    await act(async () => refuse());
    await act(async () => {
      await vi.advanceTimersByTimeAsync(ACTION_RETRY_MS);
    });

    expect(sentTo(api).map(({ runId }) => runId)).toEqual(['run-A', 'run-A']);
  });

  it('sends a team’s waiting review once its lead’s turn is over, while the run goes on', async () => {
    vi.useFakeTimers();
    const sendTeamReview = vi.fn(async () => ({ seq: 12, sent: 1 }));
    const shared = { api: chatApi(), teamApi: { sendTeamReview } };
    await render(propsOf({ ...shared, isTeam: true, agentWorking: true }));
    await act(async () => {
      await seen!.send(null);
    });
    await render(propsOf({ ...shared, runId: 'run-B' }));
    await announce({ runId: 'run-A', status: 'running', rootsWorking: 1 });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(ACTION_RETRY_MS);
    });
    expect(sendTeamReview).not.toHaveBeenCalled();

    await announce({ runId: 'run-A', status: null, rootsWorking: 0 });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(ACTION_RETRY_MS);
    });
    expect(sendTeamReview).toHaveBeenCalledTimes(1);
  });

  it('delivers a waiting review after the screen it was sent from is gone', async () => {
    const api = chatApi();
    await render(propsOf({ api, agentWorking: true }));
    await act(async () => {
      await seen!.send('note for A');
    });
    await act(async () => root!.unmount());
    root = null;
    expect(sentTo(api)).toEqual([]);

    await render(propsOf({ api, runId: 'run-B' }));

    expect(sentTo(api)).toEqual([{ runId: 'run-A', note: 'note for A' }]);
  });
});

describe('useReviewComments — the note of a review that did not go out', () => {
  it('keeps it when the daemon refuses the review and when the wait is cancelled', async () => {
    const api = chatApi({
      sendChatReview: vi.fn(async () => {
        throw refusal(400, {
          code: 'REVIEW_TOO_LARGE',
          message: 'a review carries at most 50 comments',
        });
      }),
    });
    const props: Props = {
      api,
      teamApi: TEAMS,
      client: EVENTS,
      runId: 'run-1',
      isTeam: false,
      agentWorking: false,
    };
    await render(props);
    await act(async () => {
      seen!.note.set('A long note');
      await seen!.send('A long note');
    });
    expect(seen!.error).toBe('A review carries at most 50 comments');
    expect(seen!.note.get()).toBe('A long note');

    await render({ ...props, agentWorking: true });
    await act(async () => {
      await seen!.send('A long note');
    });
    expect(seen!.sending).toBe('waiting');
    await act(async () => seen!.cancelWaiting());
    expect(seen!.sending).toBe('idle');
    expect(seen!.note.get()).toBe('A long note');
  });
});
