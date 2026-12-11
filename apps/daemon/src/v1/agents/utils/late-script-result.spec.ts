import { describe, expect, it } from 'vitest';

import type { ItemWire } from '../chat.types';
import {
  asLateResultRow,
  lateRefusalText,
  lateResultText,
} from './late-script-result';

function userMessage(text: string): ItemWire {
  return {
    id: 'i-1',
    runId: 'r-1',
    memberId: 'lead',
    seq: 7,
    kind: 'message',
    role: 'user',
    payload: { text },
    createdAt: '2026-12-08T10:00:00.000Z',
  };
}

describe('asLateResultRow', () => {
  it('draws a late result stored as the user’s message as a geniro row', () => {
    const text = lateResultText(
      'geniro.ask_user_question({"questions":[{"header":"Ship (label)"}]})',
      'The user responded: Add the label',
    );

    const row = asLateResultRow(userMessage(text));

    expect(row).toMatchObject({
      id: 'i-1',
      seq: 7,
      kind: 'system',
      role: null,
      payload: {
        severity: 'info',
        woke: true,
        lateResult: true,
        message:
          'geniro.ask_user_question finished after the script stopped waiting — its result (1 KB) went to the agent.',
      },
    });
  });

  it('does the same for a call that never ran and for a namespace call', () => {
    expect(
      asLateResultRow(
        userMessage(
          lateRefusalText('geniro.delete_team({"id":"t"})', 'denied'),
        ),
      ).kind,
    ).toBe('system');
    expect(
      asLateResultRow(userMessage(lateResultText('mcp.linear({"q":1})', 'ok')))
        .kind,
    ).toBe('system');
  });

  it('marks a late result row written before the mark, so it is never drawn', () => {
    const stored = {
      ...userMessage(''),
      kind: 'system' as const,
      role: null,
      payload: {
        severity: 'info',
        message:
          'geniro.call_agent finished after the script stopped waiting — its result (3 KB) went to the agent.',
        woke: false,
      },
    };

    expect(asLateResultRow(stored).payload).toEqual({
      ...stored.payload,
      lateResult: true,
    });
  });

  it('leaves every other system row as it is', () => {
    const other = {
      ...userMessage(''),
      kind: 'system' as const,
      role: null,
      payload: { severity: 'info', message: 'Builder finished call-1.' },
    };
    const quoted = {
      ...other,
      payload: {
        origin: 'cli',
        message:
          'geniro.call_agent finished after the script stopped waiting — its result (3 KB) went to the agent.',
      },
    };

    expect(asLateResultRow(other)).toBe(other);
    expect(asLateResultRow(quoted)).toBe(quoted);
  });

  it('leaves the user’s own words alone, even when they quote the sentence', () => {
    const own = userMessage(
      'Why did it say "call your execute script was waiting on has finished: "?',
    );
    expect(asLateResultRow(own)).toBe(own);
    const agent = {
      ...userMessage(lateResultText('geniro.x({})', 'ok')),
      role: 'assistant' as const,
    };
    expect(asLateResultRow(agent)).toBe(agent);
  });
});
