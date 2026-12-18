import { describe, expect, it } from 'vitest';

import { freshVocabularyStore } from '../adapters/__tests__/fresh-vocabulary-store';
import { ClaudeAdapter } from '../adapters/claude/claude.adapter';
import { CodexAdapter } from '../adapters/codex/codex.adapter';
import { CursorAcpAdapter } from '../adapters/cursor-acp/cursor-acp.adapter';
import { GrokAdapter } from '../adapters/grok/grok.adapter';
import type { ItemWire } from '../chat.types';
import { joinsRunningTurn } from './follow-up-joins';
import {
  asLateResultRow,
  handBackText,
  lateRefusalText,
  lateResultNotice,
  lateResultText,
} from './late-script-result';

describe('a late script result, by CLI', () => {
  it.each([
    ['claude', new ClaudeAdapter(), true],
    ['codex', new CodexAdapter(), true],
    [
      'cursor-agent',
      new CursorAcpAdapter({ vocabularyStore: freshVocabularyStore() }),
      false,
    ],
    [
      'grok',
      new GrokAdapter({ vocabularyStore: freshVocabularyStore() }),
      false,
    ],
  ])(
    'joins the running turn of %s only where a message neither waits nor interrupts its step',
    (_cli, adapter, joins) => {
      expect(joinsRunningTurn(adapter.getConfig().followUp)).toBe(joins);
    },
  );

  it('tells the agent to go on with other work and how the result reaches it', () => {
    const joined = handBackText({
      waitingFor: 'geniro.x({}) to finish',
      call: 'geniro.x({})',
      joins: true,
    });
    const after = handBackText({
      waitingFor: 'geniro.x({}) to finish',
      call: 'geniro.x({})',
      joins: false,
    });
    for (const text of [joined, after]) {
      expect(text).toContain(
        'Meanwhile, go on with any work that does not need its result.',
      );
      expect(text).toContain('do not make it again');
      expect(text).not.toContain('end your turn now');
    }
    expect(joined).toContain('reaches you as a message while you keep working');
    expect(after).toContain(
      'arrives as your next message once your turn has ended',
    );
  });
});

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

describe('lateResultNotice', () => {
  it('names a geniro tool as geniro.<tool> and a namespace call as the script wrote it', () => {
    expect(lateResultNotice('show_chart', 'drawn')).toMatch(
      /^geniro\.show_chart finished/,
    );
    expect(lateResultNotice('sh.run', 'done')).toMatch(/^sh\.run finished/);
  });
});
