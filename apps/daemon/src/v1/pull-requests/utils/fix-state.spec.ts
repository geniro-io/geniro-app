import { describe, expect, it } from 'vitest';

import type { PullRequestFixConfig } from '../../agents/chat.types';
import type { FixChoice } from '../../agents/utils/pull-request-fix';
import { fixStateOf } from './fix-state';

const DAY = (day: number): string =>
  `2026-12-${String(day).padStart(2, '0')}T10:00:00.000Z`;
const UNTOUCHED: FixChoice = { choice: null, at: null };
const on = (day: number): FixChoice => ({ choice: 'on', at: DAY(day) });
const off = (day: number): FixChoice => ({ choice: 'off', at: DAY(day) });
const app = (
  autoFix: boolean,
  offSince: string | null = null,
): PullRequestFixConfig => ({ autoFix, offSince, followSince: DAY(1) });

describe('fixStateOf', () => {
  it.each<
    [
      string,
      PullRequestFixConfig,
      FixChoice,
      FixChoice & { openedAt?: string },
      ReturnType<typeof fixStateOf>,
    ]
  >([
    [
      'nothing was touched',
      app(true),
      UNTOUCHED,
      UNTOUCHED,
      { on: true, from: 'app' },
    ],
    [
      'the pull request was switched off',
      app(true),
      UNTOUCHED,
      off(5),
      { on: false, from: 'pull_request' },
    ],
    [
      'the chat was switched off',
      app(true),
      off(5),
      UNTOUCHED,
      { on: false, from: 'chat' },
    ],
    [
      'one pull request was switched on after its chat was switched off',
      app(true),
      off(5),
      on(6),
      { on: true, from: 'pull_request' },
    ],
    [
      'the chat was switched off after one pull request was switched on',
      app(true),
      off(6),
      on(5),
      { on: false, from: 'chat' },
    ],
    [
      'the app is off',
      app(false, DAY(5)),
      UNTOUCHED,
      UNTOUCHED,
      { on: false, from: 'app' },
    ],
    [
      'the chat was switched on after the app was switched off',
      app(false, DAY(5)),
      on(6),
      UNTOUCHED,
      { on: true, from: 'chat' },
    ],
    [
      'the app was switched off after the chat was switched on',
      app(false, DAY(6)),
      on(5),
      UNTOUCHED,
      { on: false, from: 'app' },
    ],
    [
      'the app was switched off after the pull request was switched on',
      app(false, DAY(6)),
      UNTOUCHED,
      on(5),
      { on: false, from: 'app' },
    ],
    [
      'the app is on again over a pull request the user switched off',
      app(true, DAY(5)),
      UNTOUCHED,
      off(4),
      { on: false, from: 'pull_request' },
    ],
    [
      'the pull request was opened before the update',
      app(true),
      UNTOUCHED,
      { ...UNTOUCHED, openedAt: '2026-11-30T10:00:00.000Z' },
      { on: false, from: 'opened_before' },
    ],
    [
      'the chat was switched on over a pull request opened before the update',
      app(true),
      on(5),
      { ...UNTOUCHED, openedAt: '2026-11-30T10:00:00.000Z' },
      { on: true, from: 'chat' },
    ],
    [
      'a pull request opened before the update was switched on itself',
      app(true),
      UNTOUCHED,
      { ...on(5), openedAt: '2026-11-30T10:00:00.000Z' },
      { on: true, from: 'pull_request' },
    ],
  ])('%s', (_name, config, chat, pr, expected) => {
    expect(fixStateOf({ openedAt: DAY(3), ...pr }, chat, config)).toEqual(
      expected,
    );
  });
});
