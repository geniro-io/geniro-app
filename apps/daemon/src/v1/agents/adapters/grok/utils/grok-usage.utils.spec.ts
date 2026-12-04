import { describe, expect, it } from 'vitest';

import { NO_PLAN_LIMITS } from '../../adapter.types';
import {
  hoistPromptUsage,
  readGrokPlanLimits,
  readGrokSessionSpend,
} from './grok-usage.utils';

const CONVERSATION = 'e63a96fa-b034-4754-bbd3-73ed4ae3941a';

describe('hoistPromptUsage', () => {
  it('moves the prompt reply’s _meta.usage to usage, where the turn reads its tokens (documented shape)', () => {
    expect(
      hoistPromptUsage({
        jsonrpc: '2.0',
        id: 3,
        result: {
          stopReason: 'end_turn',
          _meta: { usage: { inputTokens: 10, outputTokens: 3 } },
        },
      }),
    ).toEqual({
      jsonrpc: '2.0',
      id: 3,
      result: {
        stopReason: 'end_turn',
        _meta: { usage: { inputTokens: 10, outputTokens: 3 } },
        usage: { inputTokens: 10, outputTokens: 3 },
      },
    });
  });

  it('leaves a reply that already carries usage alone (documented shape)', () => {
    const frame = {
      jsonrpc: '2.0',
      id: 3,
      result: {
        stopReason: 'end_turn',
        usage: { inputTokens: 1 },
        _meta: { usage: { inputTokens: 10 } },
      },
    };
    expect(hoistPromptUsage(frame)).toBe(frame);
  });

  it('leaves a notification alone, whatever it carries (documented shape)', () => {
    const frame = {
      jsonrpc: '2.0',
      method: 'session/prompt_complete',
      result: { stopReason: 'end_turn', _meta: { usage: { inputTokens: 10 } } },
    };
    expect(hoistPromptUsage(frame)).toBe(frame);
  });

  it('leaves a reply with no _meta alone (documented shape)', () => {
    const frame = { jsonrpc: '2.0', id: 3, result: { stopReason: 'end_turn' } };
    expect(hoistPromptUsage(frame)).toBe(frame);
  });
});

const SESSION_USAGE = JSON.stringify({
  sessionId: CONVERSATION,
  updatedAt: '2026-12-04T10:05:00Z',
  session: { primaryModelId: 'grok-4.7' },
  turns: [
    {
      turnNumber: 1,
      turnId: 't1',
      endedAt: '2026-12-04T10:00:00Z',
      costUsdTicks: 150000000000,
    },
    {
      turnNumber: 2,
      endedAt: '2026-12-04T10:02:00Z',
      costUsdTicks: 25000000000,
      primaryModelId: 'composer-2.5',
    },
    {
      turnNumber: 3,
      turnId: 't3',
      endedAt: '2026-12-04T10:03:00Z',
      costUsdTicks: 10,
      costIsPartial: true,
    },
    {
      turnNumber: 4,
      turnId: 't4',
      endedAt: '2026-12-04T10:04:00Z',
      costUsdTicks: 10,
      usageIsIncomplete: true,
    },
    {
      turnNumber: 5,
      turnId: 't5',
      endedAt: '2026-12-04T10:04:30Z',
    },
  ],
});

describe('readGrokSessionSpend', () => {
  it('reads one charge per turn in cents, and leaves out a turn whose cost is partial, incomplete or missing (documented shape)', () => {
    expect(readGrokSessionSpend(SESSION_USAGE, CONVERSATION)).toEqual([
      {
        conversationId: CONVERSATION,
        key: 't1',
        atMs: Date.parse('2026-12-04T10:00:00Z'),
        model: 'grok-4.7',
        cents: 1500,
      },
      {
        conversationId: CONVERSATION,
        key: 'turn-2',
        atMs: Date.parse('2026-12-04T10:02:00Z'),
        model: 'composer-2.5',
        cents: 250,
      },
    ]);
  });

  it('answers null for a reply that is not the usage envelope (documented shape)', () => {
    expect(readGrokSessionSpend('not json', CONVERSATION)).toBeNull();
    expect(
      readGrokSessionSpend(
        JSON.stringify({ sessionId: CONVERSATION, session: {} }),
        CONVERSATION,
      ),
    ).toBeNull();
  });
});

describe('readGrokPlanLimits', () => {
  it('tells a team-managed account from a plan of its own (recorded live, grok 2.0.9)', () => {
    expect(readGrokPlanLimits('{"status":"managedByTeam"}')).toBe(
      NO_PLAN_LIMITS,
    );
  });

  it.each(['apiKey', 'modelEndpoint', 'selfMetered', 'noBillingData'])(
    'tells a %s account from a plan of its own (documented shape)',
    (status) => {
      expect(readGrokPlanLimits(JSON.stringify({ status }))).toBe(
        NO_PLAN_LIMITS,
      );
    },
  );

  it('reads the weekly window from the reply itself (documented shape)', () => {
    expect(
      readGrokPlanLimits(
        JSON.stringify({
          status: 'planUsage',
          period: 'weekly',
          usedPercent: 42,
          resetsAtMs: 1765000000000,
        }),
      ),
    ).toEqual({
      plan: null,
      estimated: false,
      windows: [
        {
          key: 'weekly',
          label: 'Weekly limit',
          percent: 42,
          resetsAt: new Date(1765000000000).toISOString(),
        },
      ],
    });
  });

  it('reads the same window from a nested planUsage object (documented shape)', () => {
    expect(
      readGrokPlanLimits(
        JSON.stringify({
          status: 'planUsage',
          planUsage: {
            period: 'weekly',
            usedPercent: 42,
            resetsAtMs: 1765000000000,
          },
        }),
      ),
    ).toMatchObject({
      windows: [
        {
          key: 'weekly',
          label: 'Weekly limit',
          percent: 42,
          resetsAt: new Date(1765000000000).toISOString(),
        },
      ],
    });
  });

  it('reads each window of a limits list under its own period (documented shape)', () => {
    expect(
      readGrokPlanLimits(
        JSON.stringify({
          limits: [{ period: 'monthly', usedPercent: 10 }],
        }),
      ),
    ).toMatchObject({
      windows: [
        {
          key: 'monthly',
          label: 'Monthly limit',
          percent: 10,
          resetsAt: null,
        },
      ],
    });
  });

  it('answers null for a reply that names no usedPercent, or is not JSON (documented shape)', () => {
    expect(
      readGrokPlanLimits(
        JSON.stringify({ status: 'planUsage', period: 'weekly' }),
      ),
    ).toBeNull();
    expect(readGrokPlanLimits('Usage: 42%')).toBeNull();
  });
});
