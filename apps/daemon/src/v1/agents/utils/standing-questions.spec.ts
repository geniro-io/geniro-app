import { describe, expect, it, vi } from 'vitest';

import { type HostQuestion, type HostQuestionOutcome } from '../chat.types';
import {
  askThroughStanding,
  sameQuestions,
  StandingQuestions,
} from './standing-questions';

const QUESTIONS: HostQuestion[] = [
  { question: 'Which database?', options: [{ label: 'SQLite' }] },
];

const SWEPT: HostQuestionOutcome = {
  status: 'unavailable',
  reason: 'the turn ended before the question was answered',
};

const ABANDONED: HostQuestionOutcome = {
  status: 'unavailable',
  reason: 'the agent stopped waiting for this answer',
};

describe('StandingQuestions.keyFor', () => {
  it('gives a re-ask with the identical words the same card', () => {
    expect(StandingQuestions.keyFor('Pick one', QUESTIONS)).toBe(
      StandingQuestions.keyFor('Pick one', QUESTIONS),
    );
  });

  it('gives a REWORDED question its own card', () => {
    expect(StandingQuestions.keyFor('Pick one', QUESTIONS)).not.toBe(
      StandingQuestions.keyFor('Pick one', [
        { question: 'Which store?', options: [{ label: 'SQLite' }] },
      ]),
    );
  });
});

describe('sameQuestions', () => {
  const asked = {
    title: null,
    questions: [
      {
        question: 'May schedules be deleted from a chat?',
        header: 'Delete',
        options: [
          { label: 'Yes', description: 'A card with a red button.' },
          { label: 'No' },
        ],
      },
    ],
  };
  const [question] = asked.questions;

  it('reads a card typed again with an option described in other words as the same question', () => {
    expect(
      sameQuestions(asked, {
        title: null,
        questions: [
          {
            ...question!,
            options: [
              { label: 'Yes', description: 'The card has a red button.' },
              { label: 'No' },
            ],
          },
        ],
      }),
    ).toBe(true);
  });

  it.each([
    ['another title', { ...asked, title: 'Schedules' }],
    [
      'another question',
      { title: null, questions: [{ ...question!, question: 'And paused?' }] },
    ],
    [
      'another option',
      {
        title: null,
        questions: [
          { ...question!, options: [{ label: 'Yes' }, { label: 'Never' }] },
        ],
      },
    ],
    ['one question more', { title: null, questions: [question!, question!] }],
  ])('reads %s as a different one', (_what, other) => {
    expect(sameQuestions(asked, other)).toBe(false);
  });
});

describe('StandingQuestions — one call on the line', () => {
  it('resolves the waiting call and takes the card down', () => {
    const cards = new StandingQuestions();
    const key = StandingQuestions.keyFor(null, QUESTIONS);
    const waiting = vi.fn();
    const card = cards.open(key, 'req-1', waiting);

    cards.deliver(key, card, { status: 'answered', answer: 'SQLite' });

    expect(waiting).toHaveBeenCalledWith({
      status: 'answered',
      answer: 'SQLite',
    });
    expect(cards.peek(key)).toBeUndefined();
  });

  it('sweeps a card nobody answered, so the parked call is not left waiting', () => {
    const cards = new StandingQuestions();
    const key = StandingQuestions.keyFor(null, QUESTIONS);
    const waiting = vi.fn();
    cards.open(key, 'req-1', waiting);

    cards.sweep(SWEPT);

    expect(waiting).toHaveBeenCalledWith(SWEPT);
    expect(cards.peek(key)).toBeUndefined();
  });
});

describe('StandingQuestions — the call gave up before the user answered', () => {
  it('DETACHES the call and leaves the card standing', () => {
    const cards = new StandingQuestions();
    const key = StandingQuestions.keyFor(null, QUESTIONS);
    const first = vi.fn();
    const card = cards.open(key, 'req-1', first);

    expect(cards.detach(card, first)).toBe(true);
    expect(first).toHaveBeenCalledWith(ABANDONED);
    // The buttons still work: the card is still up and still answerable.
    expect(cards.peek(key)).toBe(card);
    expect(card.closed).toBe(false);
  });

  it('HOLDS an answer given while no call is in flight, and the retry collects it', () => {
    const cards = new StandingQuestions();
    const key = StandingQuestions.keyFor(null, QUESTIONS);
    const first = vi.fn();
    const card = cards.open(key, 'req-1', first);
    cards.detach(card, first);

    cards.deliver(key, card, { status: 'answered', answer: 'SQLite' });

    // The observable is that nobody was resolved and the outcome is collectable
    // — not a boolean the caller is documented never to branch on.
    expect(first).toHaveBeenCalledTimes(1);
    expect(first).toHaveBeenCalledWith(ABANDONED);
    expect(cards.collectHeld(key)).toEqual({
      status: 'answered',
      answer: 'SQLite',
    });
    // Collected once and forgotten — a second retry must not be handed it again.
    expect(cards.peek(key)).toBeUndefined();
  });

  it('puts the question again when the answer held for the retry is void by then', async () => {
    const settled: string[] = [];
    const cards = new StandingQuestions(
      (id) => settled.push(id),
      (outcome) => outcome.status === 'answered' && outcome.answer === 'Go on.',
    );
    const key = StandingQuestions.keyFor(null, QUESTIONS);
    const first = vi.fn();
    const card = cards.open(key, 'req-1', first);
    cards.detach(card, first);
    cards.deliver(key, card, { status: 'answered', answer: 'Go on.' });

    const retry = askThroughStanding(
      cards,
      key,
      undefined,
      async () => 'req-2',
      () => undefined,
    );
    await vi.waitFor(() => expect(cards.peek(key)?.requestId).toBe('req-2'));
    expect(settled).toEqual(['req-1']);
    cards.deliver(key, cards.peek(key)!, {
      status: 'answered',
      answer: 'SQLite',
    });
    await expect(retry).resolves.toEqual({
      status: 'answered',
      answer: 'SQLite',
    });
  });

  it('says an answer found nobody, and gives up at the turn’s end what no retry collected', () => {
    const collected: string[] = [];
    const cards = new StandingQuestions((id) => collected.push(id));
    const open = (title: string, id: string) => {
      const key = StandingQuestions.keyFor(title, QUESTIONS);
      const call = vi.fn();
      return { key, call, card: cards.open(key, id, call) };
    };
    const heard = open('Heard', 'req-1');
    const retried = open('Retried', 'req-2');
    const left = open('Left', 'req-3');
    const unanswered = open('Unanswered', 'req-4');
    cards.detach(retried.card, retried.call);
    cards.detach(left.card, left.call);
    const said = { status: 'answered', answer: 'SQLite' } as const;

    expect(cards.deliver(heard.key, heard.card, said)).toBe(true);
    expect(cards.deliver(retried.key, retried.card, said)).toBe(false);
    expect(cards.deliver(left.key, left.card, said)).toBe(false);
    cards.collectHeld(retried.key);

    expect(collected).toEqual(['req-2']);
    expect(cards.takeHeld()).toEqual([{ requestId: 'req-3', outcome: said }]);
    expect(cards.takeHeld()).toEqual([]);
    expect(cards.peek(unanswered.key)).toBe(unanswered.card);
  });

  it("does not let an OLD call's abort detach the retry that adopted the card", () => {
    const cards = new StandingQuestions();
    const key = StandingQuestions.keyFor(null, QUESTIONS);
    const first = vi.fn();
    const card = cards.open(key, 'req-1', first);
    const retry = vi.fn();
    cards.adopt(card, retry);

    expect(cards.detach(card, first)).toBe(false);
    expect(retry).not.toHaveBeenCalled();
    expect(card.waiting).toBe(retry);
  });
});

describe('StandingQuestions.adopt — the displaced resolver is settled, never dropped', () => {
  it('settles a live resolver it overwrites', () => {
    const cards = new StandingQuestions();
    const key = StandingQuestions.keyFor(null, QUESTIONS);
    const first = vi.fn();
    const card = cards.open(key, 'req-1', first);

    // The first client's deadline lapsed without its cancellation arriving, so
    // `first` is still parked when the retry adopts the card. Overwriting it
    // left that `tools/call` handler never returning — its hijacked HTTP
    // response never written and its socket open for the life of the process.
    const retry = vi.fn();
    cards.adopt(card, retry);

    expect(first).toHaveBeenCalledWith(ABANDONED);
    expect(card.waiting).toBe(retry);
    expect(retry).not.toHaveBeenCalled();
  });

  it('leaves the adopting call parked, so the user can still answer it', () => {
    const cards = new StandingQuestions();
    const key = StandingQuestions.keyFor(null, QUESTIONS);
    const card = cards.open(key, 'req-1', vi.fn());
    const retry = vi.fn();
    cards.adopt(card, retry);

    cards.deliver(key, card, { status: 'answered', answer: 'SQLite' });

    expect(retry).toHaveBeenCalledWith({
      status: 'answered',
      answer: 'SQLite',
    });
  });

  it('settles nothing when the card was already detached', () => {
    const cards = new StandingQuestions();
    const key = StandingQuestions.keyFor(null, QUESTIONS);
    const first = vi.fn();
    const card = cards.open(key, 'req-1', first);
    cards.detach(card, first);
    first.mockClear();

    cards.adopt(card, vi.fn());

    expect(first).not.toHaveBeenCalled();
  });

  it('does not settle a resolver adopting the card it already holds', () => {
    const cards = new StandingQuestions();
    const key = StandingQuestions.keyFor(null, QUESTIONS);
    const only = vi.fn();
    const card = cards.open(key, 'req-1', only);

    cards.adopt(card, only);

    expect(only).not.toHaveBeenCalled();
    expect(card.waiting).toBe(only);
  });
});

describe('StandingQuestions.sweep', () => {
  it('answers every card still open', () => {
    const cards = new StandingQuestions();
    const one = vi.fn();
    const two = vi.fn();
    cards.open(StandingQuestions.keyFor('a', QUESTIONS), 'req-1', one);
    cards.open(StandingQuestions.keyFor('b', QUESTIONS), 'req-2', two);

    cards.sweep(SWEPT);

    expect(one).toHaveBeenCalledWith(SWEPT);
    expect(two).toHaveBeenCalledWith(SWEPT);
  });

  it('does not re-answer a call the card already answered', () => {
    const cards = new StandingQuestions();
    const key = StandingQuestions.keyFor(null, QUESTIONS);
    const waiting = vi.fn();
    const card = cards.open(key, 'req-1', waiting);
    cards.deliver(key, card, { status: 'declined' });

    cards.sweep(SWEPT);

    expect(waiting).toHaveBeenCalledTimes(1);
    expect(waiting).toHaveBeenCalledWith({ status: 'declined' });
  });

  it('leaves a HELD answer alone — the retry still collects it', () => {
    const cards = new StandingQuestions();
    const key = StandingQuestions.keyFor(null, QUESTIONS);
    const first = vi.fn();
    const card = cards.open(key, 'req-1', first);
    cards.detach(card, first);
    cards.deliver(key, card, { status: 'answered', answer: 'SQLite' });

    cards.sweep(SWEPT);

    expect(cards.collectHeld(key)).toEqual({
      status: 'answered',
      answer: 'SQLite',
    });
  });
});

describe('StandingQuestions — handing a card over at the turn end', () => {
  it('names every open card, oldest first, skipping one already answered', () => {
    const cards = new StandingQuestions();
    const older = StandingQuestions.keyFor('Older', QUESTIONS);
    const newer = StandingQuestions.keyFor('Newer', QUESTIONS);
    const answered = StandingQuestions.keyFor('Answered', QUESTIONS);
    cards.open(older, 'req-1', vi.fn());
    cards.open(newer, 'req-2', vi.fn());
    const done = cards.open(answered, 'req-3', vi.fn());
    cards.deliver(answered, done, { status: 'declined' });

    expect(cards.unanswered()).toEqual([
      { key: older, requestId: 'req-1' },
      { key: newer, requestId: 'req-2' },
    ]);
  });

  it('hands back the parked call unanswered, and the sweep no longer closes that card', () => {
    const cards = new StandingQuestions();
    const kept = StandingQuestions.keyFor('Kept', QUESTIONS);
    const other = StandingQuestions.keyFor('Other', QUESTIONS);
    const keptCall = vi.fn();
    const otherCall = vi.fn();
    cards.open(kept, 'req-1', keptCall);
    cards.open(other, 'req-2', otherCall);

    const parked = cards.handOver(kept);
    cards.sweep(SWEPT);

    expect(parked).toBe(keptCall);
    expect(keptCall).not.toHaveBeenCalled();
    expect(otherCall).toHaveBeenCalledWith(SWEPT);
    expect(cards.handOver(kept)).toBeNull();
    expect(cards.unanswered()).toEqual([]);
  });
});
