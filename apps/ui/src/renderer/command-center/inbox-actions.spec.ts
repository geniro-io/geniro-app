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
  'open-chat': true,
  'go-to-thread': true,
  dismiss: true,
};

const NONE: Readonly<Record<InboxAction, boolean>> = {
  reply: false,
  archive: false,
  unarchive: false,
  retry: false,
  'open-chat': false,
  'go-to-thread': false,
  dismiss: false,
};

const OPENERS: InboxAction[] = ['open-chat', 'go-to-thread'];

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
        row: ['reply', ...OPENERS],
        apart: 'dismiss',
        more: [],
      },
    },
    {
      name: 'an archived finished thread: unarchive first, dismiss apart',
      state: card('finished', { archived: true }),
      expected: {
        primary: 'unarchive',
        row: ['reply', ...OPENERS],
        apart: 'dismiss',
        more: [],
      },
    },
    {
      name: 'an archived failed card: unarchive first, nothing apart',
      state: card('failed', { archived: true }),
      expected: {
        primary: 'unarchive',
        row: ['reply', ...OPENERS],
        apart: null,
        more: [],
      },
    },
    {
      name: 'a decision: reply first, archive in the row, dismiss apart',
      state: card('decision'),
      expected: {
        primary: 'reply',
        row: ['archive', ...OPENERS],
        apart: 'dismiss',
        more: [],
      },
    },
    {
      name: 'a finished thread: archive first, dismiss apart',
      state: card('finished'),
      expected: {
        primary: 'archive',
        row: ['reply', ...OPENERS],
        apart: 'dismiss',
        more: [],
      },
    },
    {
      name: 'a failed solo chat: retry first, archive apart',
      state: card('failed'),
      expected: {
        primary: 'retry',
        row: ['reply', ...OPENERS],
        apart: 'archive',
        more: [],
      },
    },
  ])('$name', ({ state, expected }) => {
    expect(inboxActionsOf(state, ALL)).toEqual(expected);
  });

  it('gives a failed team run no retry: reply first, archive in the row, nothing apart', () => {
    expect(inboxActionsOf(card('failed'), allow({ retry: false }))).toEqual({
      primary: 'reply',
      row: ['archive', ...OPENERS],
      apart: null,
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
      row: [...OPENERS],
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

describe('inboxActionsOf on a phone — Reply, the two ways in, the rest behind ⋯', () => {
  it.each<ActionCase>([
    {
      name: 'a decision: Dismiss and Archive move into ⋯',
      state: card('decision'),
      expected: {
        primary: 'reply',
        row: [...OPENERS],
        apart: null,
        more: ['dismiss', 'archive'],
      },
    },
    {
      name: 'a finished thread: Reply leads, Archive and Dismiss move into ⋯',
      state: card('finished'),
      expected: {
        primary: 'reply',
        row: [...OPENERS],
        apart: null,
        more: ['dismiss', 'archive'],
      },
    },
    {
      name: 'a failed solo chat: Reply leads, Retry and Archive move into ⋯',
      state: card('failed'),
      expected: {
        primary: 'reply',
        row: [...OPENERS],
        apart: null,
        more: ['retry', 'archive'],
      },
    },
    {
      name: 'an archived finished thread: Reply leads, Unarchive and Dismiss move into ⋯',
      state: card('finished', { archived: true }),
      expected: {
        primary: 'reply',
        row: [...OPENERS],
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
      row: [...OPENERS],
      apart: null,
      more: ['dismiss'],
    });
  });

  it('never draws the same way in twice when it is the only press left', () => {
    expect(
      inboxActionsOf(
        card('finished'),
        allow({ reply: false, archive: false, dismiss: false }),
        true,
      ),
    ).toEqual({
      primary: 'open-chat',
      row: ['go-to-thread'],
      apart: null,
      more: [],
    });
  });

  it('keeps at most the two ways in on the row, whatever the card', () => {
    for (const kind of ['decision', 'finished', 'failed'] as const) {
      for (const archived of [false, true]) {
        const actions = inboxActionsOf({ kind, archived }, ALL, true);
        expect(actions.row).toEqual(OPENERS);
        expect(actions.apart).toBeNull();
      }
    }
  });
});
