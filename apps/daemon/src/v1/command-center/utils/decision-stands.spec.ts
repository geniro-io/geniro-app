import { describe, expect, it } from 'vitest';

import type { CommandCenterCard } from '../command-center.types';
import { decisionStands } from './decision-stands';

const FINISHED_AT = '2026-12-17T18:00:00.000Z';

function card(
  over: {
    run?: Partial<CommandCenterCard['run']>;
  } & Partial<Omit<CommandCenterCard, 'run'>> = {},
): Pick<
  CommandCenterCard,
  'run' | 'column' | 'finishKey' | 'reply' | 'outcomeOutdated'
> {
  const { run, ...rest } = over;
  return {
    run: {
      status: 'completed',
      flag: null,
      outcome: { needsYou: 'Pick the release date' },
      attentionAt: FINISHED_AT,
      ...run,
    } as CommandCenterCard['run'],
    column: 'done',
    finishKey: 'finish-1',
    reply: null,
    outcomeOutdated: false,
    ...rest,
  };
}

describe('decisionStands', () => {
  it('stands while the recorded outcome asks the user for something nothing came after', () => {
    expect(decisionStands(card(), null)).toBe(true);
  });

  it('stands while the agent’s flag stands, an outcome or not', () => {
    expect(
      decisionStands(
        card({
          run: {
            outcome: null,
            flag: { message: 'Merge it?' } as CommandCenterCard['run']['flag'],
          },
        }),
        null,
      ),
    ).toBe(true);
  });

  it.each([
    ['the user replied', card({ reply: { at: FINISHED_AT, text: 'ok' } })],
    ['a later turn ended with no outcome', card({ outcomeOutdated: true })],
    [
      'the outcome asks nothing',
      card({
        run: {
          outcome: { needsYou: ' ' } as CommandCenterCard['run']['outcome'],
        },
      }),
    ],
    ['the thread failed', card({ run: { status: 'failed' } })],
    ['the board names no finish', card({ column: 'working', finishKey: null })],
  ])('does not stand once %s', (_why, input) => {
    expect(decisionStands(input, null)).toBe(false);
  });

  it('stands for a flag raised after the dismissal on a finish that did not move, and not once it is lowered', () => {
    const dismissal = {
      finishKey: 'older',
      dismissedAt: new Date('2026-12-17T18:05:00.000Z'),
    };
    const flag = {
      message: 'Merge it?',
      at: '2026-12-17T18:06:00.000Z',
    } as CommandCenterCard['run']['flag'];

    expect(decisionStands(card({ run: { flag } }), dismissal)).toBe(true);
    expect(decisionStands(card(), dismissal)).toBe(false);
  });

  it('does not stand once the user dismissed that finish, by its key or after it', () => {
    expect(
      decisionStands(card(), {
        finishKey: 'finish-1',
        dismissedAt: new Date('2026-12-17T17:00:00.000Z'),
      }),
    ).toBe(false);
    expect(
      decisionStands(card(), {
        finishKey: 'older',
        dismissedAt: new Date('2026-12-17T18:05:00.000Z'),
      }),
    ).toBe(false);
    expect(
      decisionStands(card(), {
        finishKey: 'older',
        dismissedAt: new Date('2026-12-17T17:00:00.000Z'),
      }),
    ).toBe(true);
  });
});
