import { describe, expect, it } from 'vitest';

import {
  type InboxAction,
  type InboxActions,
  inboxActionsOf,
  type InboxCardState,
} from './inbox-actions';

const ALL: Readonly<Record<InboxAction, boolean>> = {
  reply: true,
  archive: true,
  unarchive: true,
  retry: true,
  'go-to-thread': true,
  dismiss: true,
};

const NONE: Readonly<Record<InboxAction, boolean>> = {
  reply: false,
  archive: false,
  unarchive: false,
  retry: false,
  'go-to-thread': false,
  dismiss: false,
};

type ActionCase = {
  name: string;
  state: InboxCardState;
  expected: InboxActions;
};

function card(
  kind: InboxCardState['kind'],
  flags: Partial<Pick<InboxCardState, 'archived'>> = {},
): InboxCardState {
  return { kind, archived: false, ...flags };
}

function allow(
  changes: Partial<Record<InboxAction, boolean>>,
): Readonly<Record<InboxAction, boolean>> {
  return { ...ALL, ...changes };
}

describe('inboxActionsOf', () => {
  it.each<ActionCase>([
    {
      name: 'an archived chat: Unarchive leads',
      state: card('finished', { archived: true }),
      expected: {
        primary: 'unarchive',
        row: ['reply', 'dismiss', 'go-to-thread'],
        more: [],
      },
    },
    {
      name: 'a decision: Reply leads, Got it stands before Archive',
      state: card('decision'),
      expected: {
        primary: 'reply',
        row: ['dismiss', 'archive', 'go-to-thread'],
        more: [],
      },
    },
    {
      name: 'a finished chat: Reply leads, Archive and Hide are two presses',
      state: card('finished'),
      expected: {
        primary: 'reply',
        row: ['archive', 'dismiss', 'go-to-thread'],
        more: [],
      },
    },
    {
      name: 'a reply that did not go out: Reply leads, no Archive',
      state: card('unsent'),
      expected: {
        primary: 'reply',
        row: ['dismiss', 'go-to-thread'],
        more: [],
      },
    },
    {
      name: 'a failed chat: Try again leads',
      state: card('failed'),
      expected: {
        primary: 'retry',
        row: ['reply', 'archive', 'dismiss', 'go-to-thread'],
        more: [],
      },
    },
  ])('$name', ({ state, expected }) => {
    expect(inboxActionsOf(state, ALL)).toEqual(expected);
  });

  it('gives the next press the lead when the first is not offered', () => {
    expect(inboxActionsOf(card('failed'), allow({ retry: false }))).toEqual({
      primary: 'reply',
      row: ['archive', 'dismiss', 'go-to-thread'],
      more: [],
    });
  });

  it('never makes the way into the chat the main press', () => {
    expect(
      inboxActionsOf(card('finished'), { ...NONE, 'go-to-thread': true }),
    ).toEqual({ primary: null, row: ['go-to-thread'], more: [] });
  });
});

describe('inboxActionsOf on a phone', () => {
  it.each<ActionCase>([
    {
      name: 'a finished chat: Archive stands by Reply, the way into the chat waits in ⋯',
      state: card('finished'),
      expected: {
        primary: 'reply',
        row: ['archive'],
        more: ['dismiss', 'go-to-thread'],
      },
    },
    {
      name: 'a decision: Got it stands on the row with Archive',
      state: card('decision'),
      expected: {
        primary: 'reply',
        row: ['dismiss', 'archive'],
        more: ['go-to-thread'],
      },
    },
    {
      name: 'a reply that did not go out: nothing to archive, so the way into the chat stays',
      state: card('unsent'),
      expected: {
        primary: 'reply',
        row: ['go-to-thread'],
        more: ['dismiss'],
      },
    },
    {
      name: 'a failed chat: Try again leads and Reply stays on the row',
      state: card('failed'),
      expected: {
        primary: 'retry',
        row: ['reply', 'go-to-thread'],
        more: ['archive', 'dismiss'],
      },
    },
    {
      name: 'an archived chat: Reply leads, Unarchive waits in ⋯',
      state: card('finished', { archived: true }),
      expected: {
        primary: 'reply',
        row: ['go-to-thread'],
        more: ['unarchive', 'dismiss'],
      },
    },
  ])('$name', ({ state, expected }) => {
    expect(inboxActionsOf(state, ALL, true)).toEqual(expected);
  });

  it('gives a failed chat that cannot be run again the row of a finished one', () => {
    expect(
      inboxActionsOf(card('failed'), allow({ retry: false }), true),
    ).toEqual({
      primary: 'reply',
      row: ['archive'],
      more: ['dismiss', 'go-to-thread'],
    });
  });

  it('keeps the way into a chat that cannot be archived on the row', () => {
    expect(
      inboxActionsOf(card('finished'), allow({ archive: false }), true),
    ).toEqual({ primary: 'reply', row: ['go-to-thread'], more: ['dismiss'] });
  });
});
