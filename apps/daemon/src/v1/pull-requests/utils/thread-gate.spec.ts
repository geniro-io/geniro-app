import { describe, expect, it } from 'vitest';

import { parsePullRequestUrl } from '../../agents/utils/pull-request-ref';
import {
  AGENT_WATCH_MS,
  LIMIT_GRACE_MS,
  namesPullRequest,
  type ThreadFacts,
  threadGate,
} from './thread-gate';

const NOW = Date.parse('2026-12-20T18:00:00.000Z');
const HOUR = 60 * 60_000;

const free: ThreadFacts = {
  status: 'completed',
  limit: null,
  continuesItself: false,
  held: false,
  question: false,
  working: false,
  watches: false,
  checksOverAt: NOW - 1_000,
  folderGone: false,
};
/** Everything that can hold a thread back at once, so each row below proves it comes first. */
const everything: ThreadFacts = {
  status: 'cancelled',
  limit: { liftsAt: NOW + HOUR },
  continuesItself: false,
  held: true,
  question: true,
  working: true,
  watches: true,
  checksOverAt: NOW - 1_000,
  folderGone: true,
};

describe('threadGate', () => {
  it('opens for a thread with nothing in the way', () => {
    expect(threadGate(free, NOW)).toEqual({ open: true });
  });

  it.each<[string, Partial<ThreadFacts>, string | null]>([
    ['the user stopped it', {}, 'stopped'],
    ['a usage limit stands', { status: 'failed' }, 'usage_limit'],
    ['it ended with an error', { status: 'failed', limit: null }, 'failed'],
    [
      'a crash left its team waiting for the user',
      { status: 'completed', limit: null },
      'held',
    ],
    [
      'a question stands',
      { status: 'completed', limit: null, held: false },
      'question',
    ],
    [
      'it works',
      { status: 'completed', limit: null, held: false, question: false },
      'running_turn',
    ],
    [
      'its own monitor watches the pull request',
      {
        status: 'completed',
        limit: null,
        held: false,
        question: false,
        working: false,
      },
      'agent_watches',
    ],
    [
      'its folder is gone',
      {
        status: 'completed',
        limit: null,
        held: false,
        question: false,
        working: false,
        watches: false,
      },
      null,
    ],
  ])(
    'when %s, that decides over everything after it',
    (_name, facts, waitsFor) => {
      expect(threadGate({ ...everything, ...facts }, NOW)).toMatchObject({
        open: false,
        waitsFor,
      });
    },
  );

  it('writes to a chat two minutes after its limit lifts, and leaves a team to go on by itself', () => {
    const limited: ThreadFacts = {
      ...free,
      status: 'failed',
      limit: { liftsAt: NOW },
    };
    expect(threadGate(limited, NOW + LIMIT_GRACE_MS - 1).open).toBe(false);
    expect(threadGate(limited, NOW + LIMIT_GRACE_MS).open).toBe(true);
    expect(
      threadGate({ ...limited, continuesItself: true }, NOW + HOUR),
    ).toMatchObject({ waitsFor: 'usage_limit' });
    for (const continuesItself of [false, true]) {
      expect(
        threadGate(
          { ...limited, continuesItself, limit: { liftsAt: null } },
          NOW,
        ),
      ).toMatchObject({ waitsFor: 'failed' });
    }
  });

  it("gives the thread's own watcher three minutes after the checks end, once", () => {
    const watched = { ...free, watches: true, checksOverAt: NOW };
    expect(threadGate(watched, NOW + AGENT_WATCH_MS - 1).open).toBe(false);
    expect(threadGate(watched, NOW + AGENT_WATCH_MS).open).toBe(true);
  });

  it("lets the user's press past a stop, an error and a watcher, never past a question or a turn at work", () => {
    for (const status of ['cancelled', 'failed'] as const) {
      expect(threadGate({ ...free, status, watches: true }, NOW, true)).toEqual(
        { open: true },
      );
    }
    expect(threadGate({ ...free, question: true }, NOW, true).open).toBe(false);
    expect(threadGate({ ...free, working: true }, NOW, true).open).toBe(false);
  });
});

describe('namesPullRequest', () => {
  const github = parsePullRequestUrl('https://github.com/acme/web/pull/482')!;
  const gitlab = parsePullRequestUrl(
    'https://gitlab.com/acme/web/-/merge_requests/482',
  )!;

  it.each([
    ['CI on PR #482', github, true],
    ['gh pr checks 482 --watch', github, true],
    ['https://github.com/acme/web/pull/482', github, true],
    ['PR #4820', github, false],
    ['MR !482', github, false],
    ['port 482', github, false],
    ['MR !482', gitlab, true],
    ['glab mr view 482', gitlab, true],
    ['PR #482', gitlab, false],
    ['!4820', gitlab, false],
  ])('%s', (text, ref, named) => {
    expect(namesPullRequest(text, ref)).toBe(named);
  });
});
