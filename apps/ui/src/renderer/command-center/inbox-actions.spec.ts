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

describe('inboxActionsOf — the main action of a gallery thread card', () => {
  it.each<ActionCase>([
    {
      name: 'an archived decision: unarchive first, dismiss apart',
      state: card('decision', { archived: true }),
      expected: {
        primary: 'unarchive',
        row: ['reply', 'go-to-thread'],
        apart: 'dismiss',
        more: [],
      },
    },
    {
      name: 'an archived finished thread: unarchive first, dismiss apart',
      state: card('finished', { archived: true }),
      expected: {
        primary: 'unarchive',
        row: ['reply', 'go-to-thread'],
        apart: 'dismiss',
        more: [],
      },
    },
    {
      name: 'an archived failed card: unarchive first, dismiss apart',
      state: card('failed', { archived: true }),
      expected: {
        primary: 'unarchive',
        row: ['reply', 'go-to-thread'],
        apart: 'dismiss',
        more: [],
      },
    },
    {
      name: 'a decision: reply first, archive in the row, dismiss apart',
      state: card('decision'),
      expected: {
        primary: 'reply',
        row: ['archive', 'go-to-thread'],
        apart: 'dismiss',
        more: [],
      },
    },
    {
      name: 'a finished thread: archive first, dismiss apart',
      state: card('finished'),
      expected: {
        primary: 'archive',
        row: ['reply', 'go-to-thread'],
        apart: 'dismiss',
        more: [],
      },
    },
    {
      name: 'a reply that did not go out: reply first, the way in, dismiss apart',
      state: card('unsent'),
      expected: {
        primary: 'reply',
        row: ['go-to-thread'],
        apart: 'dismiss',
        more: [],
      },
    },
    {
      name: 'a failed solo chat: retry first, archive in the row, dismiss apart',
      state: card('failed'),
      expected: {
        primary: 'retry',
        row: ['reply', 'archive', 'go-to-thread'],
        apart: 'dismiss',
        more: [],
      },
    },
  ])('$name', ({ state, expected }) => {
    expect(inboxActionsOf(state, ALL)).toEqual(expected);
  });

  it('gives a failed team run no retry: reply first, archive in the row, dismiss apart', () => {
    expect(inboxActionsOf(card('failed'), allow({ retry: false }))).toEqual({
      primary: 'reply',
      row: ['archive', 'go-to-thread'],
      apart: 'dismiss',
      more: [],
    });
  });

  it('keeps at most three labelled actions in the row, whatever the card', () => {
    for (const kind of ['decision', 'finished', 'failed'] as const) {
      for (const archived of [false, true]) {
        expect(
          inboxActionsOf({ kind, archived }, ALL).row.length,
        ).toBeLessThanOrEqual(3);
      }
    }
  });

  it('promotes the first row action when reply is unavailable on a decision card', () => {
    expect(inboxActionsOf(card('decision'), allow({ reply: false }))).toEqual({
      primary: 'archive',
      row: ['go-to-thread'],
      apart: 'dismiss',
      more: [],
    });
  });

  it.each(['decision', 'finished'] as const)(
    'drops the apart action of a %s card when dismiss is unavailable',
    (kind) => {
      expect(
        inboxActionsOf(card(kind), allow({ dismiss: false })).apart,
      ).toBeNull();
    },
  );

  it('has no primary action and an empty row when nothing is allowed', () => {
    expect(inboxActionsOf(card('finished'), NONE)).toEqual({
      primary: null,
      row: [],
      apart: null,
      more: [],
    });
  });
});

describe('inboxActionsOf on a phone — Reply, the way in, the rest behind ⋯', () => {
  it.each<ActionCase>([
    {
      name: 'a decision: Dismiss and Archive move into ⋯',
      state: card('decision'),
      expected: {
        primary: 'reply',
        row: ['go-to-thread'],
        apart: null,
        more: ['dismiss', 'archive'],
      },
    },
    {
      name: 'a finished thread: Reply leads, Archive and Dismiss move into ⋯',
      state: card('finished'),
      expected: {
        primary: 'reply',
        row: ['go-to-thread'],
        apart: null,
        more: ['dismiss', 'archive'],
      },
    },
    {
      name: 'a reply that did not go out: Reply leads, Dismiss moves into ⋯',
      state: card('unsent'),
      expected: {
        primary: 'reply',
        row: ['go-to-thread'],
        apart: null,
        more: ['dismiss'],
      },
    },
    {
      name: 'a failed solo chat: Reply leads, Retry, Dismiss and Archive move into ⋯',
      state: card('failed'),
      expected: {
        primary: 'reply',
        row: ['go-to-thread'],
        apart: null,
        more: ['retry', 'dismiss', 'archive'],
      },
    },
    {
      name: 'an archived finished thread: Reply leads, Unarchive and Dismiss move into ⋯',
      state: card('finished', { archived: true }),
      expected: {
        primary: 'reply',
        row: ['go-to-thread'],
        apart: null,
        more: ['unarchive', 'dismiss'],
      },
    },
  ])('$name', ({ state, expected }) => {
    expect(inboxActionsOf(state, ALL, true)).toEqual(expected);
  });

  it('keeps the card main press where Reply is not offered, and leaves it out of ⋯', () => {
    expect(
      inboxActionsOf(card('finished'), allow({ reply: false }), true),
    ).toEqual({
      primary: 'archive',
      row: ['go-to-thread'],
      apart: null,
      more: ['dismiss'],
    });
  });
});
