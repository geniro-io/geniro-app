import { describe, expect, it } from 'vitest';

import { type AnswerLane, answerLaneOf } from './answer-lane';

describe('answerLaneOf', () => {
  it.each([
    [{ answeringACall: false }, true, 'user'],
    [{ answeringACall: false, lessons: 'lessons' }, true, 'lessons'],
    [
      { answeringACall: false, lessons: 'lessons_check' },
      true,
      'lessons_check',
    ],
    [{ answeringACall: true }, true, 'call'],
    [{ answeringACall: true, lessons: 'lessons' }, true, 'call'],
    [{ answeringACall: true }, false, 'call_without_tools'],
    [{ answeringACall: false }, false, 'none'],
    [{ answeringACall: false, lessons: 'lessons' }, false, 'none'],
  ] as const)(
    'reads %j with tools delivered: %s as %s',
    (turn, toolsDelivered, lane: AnswerLane) => {
      expect(answerLaneOf(turn, toolsDelivered)).toBe(lane);
    },
  );
});
