import { describe, expect, it } from 'vitest';

import { lostAnswer } from './__tests__/lost-answer';
import {
  type PressIds,
  sendOnce,
  type UnansweredPress,
} from './repeated-create';

describe('a create sent again', () => {
  const asked: PressIds[] = [];
  const lost: UnansweredPress<string>[] = [];
  const send = (sent: string, answer: () => Promise<void>) =>
    sendOnce(sent, lost, async (ids) => {
      asked.push(ids);
      await answer();
      return { id: ids.id };
    });
  const idsOf = async (
    ...presses: [sent: string, answer: () => Promise<void>][]
  ): Promise<PressIds[]> => {
    asked.length = 0;
    lost.length = 0;
    for (const [sent, answer] of presses) {
      await send(sent, answer).catch(() => undefined);
    }
    return [...asked];
  };
  const answered = (): Promise<void> => Promise.resolve();
  const unanswered = (): Promise<void> => Promise.reject(lostAnswer());
  const refused = (): Promise<void> =>
    Promise.reject(new Error('the project is archived'));

  it('keeps its id while no answer has come, and takes another once one has', async () => {
    const [first, again, next] = await idsOf(
      ['A', unanswered],
      ['A', answered],
      ['A', answered],
    );

    expect(again).toEqual(first);
    expect(next!.id).not.toBe(first!.id);
  });

  it('goes out under the same id while the first is still on its way', async () => {
    asked.length = 0;
    lost.length = 0;
    let answer: () => void = () => undefined;
    const waiting = send(
      'A',
      () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
    );
    await send('A', answered);
    answer();
    await waiting;

    expect(asked[1]).toEqual(asked[0]);
  });

  it('names the unanswered presses of a changed draft, never a refused one', async () => {
    const [first, , changed] = await idsOf(
      ['A', unanswered],
      ['B', refused],
      ['C', answered],
    );

    expect(changed!.earlierIds).toEqual([first!.id]);
    expect(changed!.id).not.toBe(first!.id);
  });
});
