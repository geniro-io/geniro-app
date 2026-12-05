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
  'new-popup': true,
  'go-to-thread': true,
  dismiss: true,
};

const NONE: Readonly<Record<InboxAction, boolean>> = {
  reply: false,
  archive: false,
  unarchive: false,
  retry: false,
  'open-chat': false,
  'new-popup': false,
  'go-to-thread': false,
  dismiss: false,
};

const OPENERS: InboxAction[] = ['open-chat', 'new-popup', 'go-to-thread'];

type ActionCase = {
  name: string;
  state: InboxCardState;
  expected: InboxActions;
};

function card(
  kind: InboxCardState['kind'],
  flags: Partial<Pick<InboxCardState, 'archived' | 'reopened'>> = {},
): InboxCardState {
  return { kind, archived: false, reopened: false, ...flags };
}

function allow(
  changes: Partial<Record<InboxAction, boolean>>,
): Readonly<Record<InboxAction, boolean>> {
  return { ...ALL, ...changes };
}

describe('inboxActionsOf — the main action of a gallery thread card', () => {
  it.each<ActionCase>([
    {
      name: 'a reopened finished card: reply first, no archive or dismiss',
      state: card('finished', { reopened: true }),
      expected: { primary: 'reply', row: [...OPENERS], apart: null },
    },
    {
      name: 'an archived decision: unarchive first, dismiss apart',
      state: card('decision', { archived: true }),
      expected: {
        primary: 'unarchive',
        row: ['reply', ...OPENERS],
        apart: 'dismiss',
      },
    },
    {
      name: 'an archived finished thread: unarchive first, dismiss apart',
      state: card('finished', { archived: true }),
      expected: {
        primary: 'unarchive',
        row: ['reply', ...OPENERS],
        apart: 'dismiss',
      },
    },
    {
      name: 'an archived failed card: unarchive first, nothing apart',
      state: card('failed', { archived: true }),
      expected: {
        primary: 'unarchive',
        row: ['reply', ...OPENERS],
        apart: null,
      },
    },
    {
      name: 'a decision: reply first, archive in the row, dismiss apart',
      state: card('decision'),
      expected: {
        primary: 'reply',
        row: ['archive', ...OPENERS],
        apart: 'dismiss',
      },
    },
    {
      name: 'a finished thread: archive first, dismiss apart',
      state: card('finished'),
      expected: {
        primary: 'archive',
        row: ['reply', ...OPENERS],
        apart: 'dismiss',
      },
    },
    {
      name: 'a failed solo chat: retry first, archive apart',
      state: card('failed'),
      expected: {
        primary: 'retry',
        row: ['reply', ...OPENERS],
        apart: 'archive',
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
    });
  });

  it('drops the new popup on a phone, leaving a row of three', () => {
    expect(
      inboxActionsOf(card('decision'), allow({ 'new-popup': false })),
    ).toEqual({
      primary: 'reply',
      row: ['archive', 'open-chat', 'go-to-thread'],
      apart: 'dismiss',
    });
  });

  it('promotes the first row action when reply is unavailable on a decision card', () => {
    expect(inboxActionsOf(card('decision'), allow({ reply: false }))).toEqual({
      primary: 'archive',
      row: [...OPENERS],
      apart: 'dismiss',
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

  it.each(['decision', 'finished', 'failed'] as const)(
    'gives a reopened %s card neither archive nor dismiss',
    (kind) => {
      const actions = inboxActionsOf(card(kind, { reopened: true }), ALL);
      const shown = [actions.primary, ...actions.row, actions.apart];
      expect(shown).not.toContain('archive');
      expect(shown).not.toContain('dismiss');
    },
  );

  it('has no primary action and an empty row when nothing is allowed', () => {
    expect(inboxActionsOf(card('finished'), NONE)).toEqual({
      primary: null,
      row: [],
      apart: null,
    });
  });
});
