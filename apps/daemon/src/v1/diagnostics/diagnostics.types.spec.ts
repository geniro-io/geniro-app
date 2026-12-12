import { describe, expect, it } from 'vitest';

import { type UiFreezeRecord, UiFreezeRecordSchema } from './diagnostics.types';

const RECORD: UiFreezeRecord = {
  kind: 'slow-input',
  ms: 1249,
  client: 'paired-device',
  userAgent:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15',
  viewport: '393x852',
  screen: 'chats',
  from: 'chats/:id',
  control: 'bottom-tab-bar:chats',
  longestBlockMs: 1002,
  fromDomNodes: 3154,
  fromTranscriptRows: 92,
  sinceLoadMs: 120_000,
  sinceForegroundMs: 4_000,
  lastInput: {
    control: 'chat-back',
    from: 'chats/:id',
    to: 'chats',
    ms: 40,
    msBefore: 300,
  },
  requests: [
    {
      method: 'GET',
      path: '/v1/chats/:id/items',
      ms: 420,
      status: 200,
      bytes: 2048,
      open: false,
    },
  ],
  socketEvents: [{ name: 'run_status', count: 4 }],
  droppedBefore: 0,
};

const request = RECORD.requests[0] as UiFreezeRecord['requests'][number];

describe('UiFreezeRecordSchema', () => {
  it('takes a record of screen names, slots, paths and timings', () => {
    expect(UiFreezeRecordSchema.safeParse(RECORD).success).toBe(true);
    expect(
      UiFreezeRecordSchema.safeParse({
        ...RECORD,
        screen: 'home',
        from: 'unknown',
      }).success,
    ).toBe(true);
  });

  it.each<[string, Partial<UiFreezeRecord>]>([
    [
      'a screen holding words',
      { screen: 'Customer ACME owes 5000 rubles call Ivan' },
    ],
    [
      'a screen with a real id',
      { screen: 'chats/5eed0000-0000-4000-8000-000000000006' },
    ],
    ['a from holding words', { from: 'call Ivan' }],
    ['a control holding a phone number', { control: '+7 916 555-01-23' }],
    ['a control with a space', { control: 'chat row' }],
    [
      'a last input naming text',
      {
        lastInput: {
          ...(RECORD.lastInput as NonNullable<UiFreezeRecord['lastInput']>),
          control: 'Send to Ivan',
        },
      },
    ],
    [
      'a path with a query',
      { requests: [{ ...request, path: '/v1/chats?q=SECRETQ' }] },
    ],
    [
      'a path with spaces and words',
      { requests: [{ ...request, path: '/v1/chats/owes 5000 rubles' }] },
    ],
    [
      'a path with an escape',
      { requests: [{ ...request, path: '/v1/chats/owes%205000' }] },
    ],
    [
      'a made-up method',
      { requests: [{ ...request, method: 'Call Ivan' as 'GET' }] },
    ],
    [
      'a socket event holding words',
      { socketEvents: [{ name: 'Ivan owes 5000', count: 1 }] },
    ],
    ['a user agent with a line break', { userAgent: 'Safari\ncall Ivan' }],
    ['a user agent outside ASCII', { userAgent: 'Safari Иван' }],
    ['a viewport holding words', { viewport: 'call Ivan' }],
  ])('refuses %s', (_label, change) => {
    expect(
      UiFreezeRecordSchema.safeParse({ ...RECORD, ...change }).success,
    ).toBe(false);
  });
});
