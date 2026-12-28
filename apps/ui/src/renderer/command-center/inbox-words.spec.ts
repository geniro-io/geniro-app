import { describe, expect, it } from 'vitest';

import { boardCard } from '../__fixtures__/board-cards';
import {
  approvalRequest,
  openRequest,
  questionRequest,
} from '../__fixtures__/open-requests';
import { bareThreadIdentity } from '../components/thread-head';
import { edgesUnder, inboxStackOf, threadNeedsOf } from './inbox-words';
import type { AttentionCard } from './use-attention-cards';

const question = (runId: string, requestId: string): AttentionCard => ({
  key: `request:${runId}:${requestId}`,
  at: null,
  kind: 'question',
  request: questionRequest(runId, requestId),
});
const approval = (runId: string): AttentionCard => ({
  key: `request:${runId}:a`,
  at: null,
  kind: 'approval',
  request: approvalRequest(runId, 'a'),
});
const decision = (runId: string): AttentionCard => ({
  key: `finished:${runId}`,
  at: null,
  kind: 'decision',
  card: boardCard(runId, {
    column: 'done',
    outcome: { summary: 'Shipped.', needsYou: 'Add the ship label.' },
  }),
});
const failed = (runId: string): AttentionCard => ({
  key: `failed:${runId}`,
  at: null,
  kind: 'failed',
  card: boardCard(runId, { status: 'failed', failure: 'Timed out' }),
});
const finished = (runId: string): AttentionCard => ({
  key: `finished:${runId}`,
  at: null,
  kind: 'finished',
  card: boardCard(runId, { column: 'done' }),
});
const review: AttentionCard = {
  key: 'review:lesson:l-1',
  at: null,
  kind: 'review',
  review: 'lesson',
  id: 'l-1',
  line: 'Quote globs in zsh',
};

describe('threadNeedsOf', () => {
  it('counts every card of a thread and names it by the first, the most urgent one', () => {
    const needs = threadNeedsOf([
      question('t1', 'q-1'),
      question('t1', 'q-2'),
      decision('t1'),
    ]);

    expect(needs.get('t1')).toEqual({
      count: 3,
      word: 'Answer',
      text: 'Which colour do you want?',
    });
  });

  it('says what to do for each kind of wait, with its words about it', () => {
    const needs = threadNeedsOf([approval('a'), decision('d'), failed('f')]);

    expect([...needs]).toEqual([
      ['a', { count: 1, word: 'Allow', text: 'ls' }],
      ['d', { count: 1, word: 'Decide', text: 'Add the ship label.' }],
      ['f', { count: 1, word: 'Try again', text: 'Timed out' }],
    ]);
  });

  it('gives a thread that only finished no word, and reviews no thread at all', () => {
    const needs = threadNeedsOf([finished('done'), review]);

    expect([...needs]).toEqual([
      ['done', { count: 1, word: null, text: null }],
    ]);
  });
});

describe('inboxStackOf', () => {
  const identities = new Map([
    [
      't1',
      {
        ...bareThreadIdentity('Billing export'),
        agentLabel: 'Claude',
      },
    ],
  ]);

  it('heads the stack with the first card: who asks, its question and the options of its one question', () => {
    const stack = inboxStackOf(
      [question('t1', 'q-1'), decision('t2')],
      identities,
    );

    expect(stack).toMatchObject({
      key: 'request:t1:q-1',
      who: 'Claude',
      line: 'Which colour do you want?',
      title: 'Billing export',
      options: ['Red', 'Blue'],
      urgent: true,
      behind: ['decision'],
    });
  });

  it('offers no options where one press could not answer: several questions, or no question', () => {
    const two = [
      { question: 'First?', header: 'A', options: [{ label: 'Yes' }] },
      { question: 'Second?', header: 'B', options: [{ label: 'No' }] },
    ];
    const several: AttentionCard = {
      key: 'request:t1:two',
      at: null,
      kind: 'question',
      request: openRequest('t1', 'two', {
        toolName: 'AskUserQuestion',
        input: { questions: two },
        questions: two,
      }),
    };

    expect(inboxStackOf([several], identities)?.options).toEqual([]);
    expect(inboxStackOf([approval('t1')], identities)?.options).toEqual([]);
  });

  it('marks neither a finished chat nor what can wait as urgent', () => {
    expect(inboxStackOf([finished('t1')], identities)?.urgent).toBe(false);
    expect(inboxStackOf([review], identities)).toMatchObject({
      urgent: false,
      who: 'Geniro',
      title: 'Lesson to review',
    });
  });

  it('shows the edges of as many cards as are behind, up to three, and nothing for no card', () => {
    expect([1, 2, 3, 7, 8, 40].map(edgesUnder)).toEqual([0, 1, 2, 2, 3, 3]);
    expect(inboxStackOf([], identities)).toBeNull();
  });
});
