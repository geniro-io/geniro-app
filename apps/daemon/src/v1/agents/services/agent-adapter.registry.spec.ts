import { describe, expect, it } from 'vitest';

import type { AgentKind } from '../../runs/runs.types';
import { freshVocabularyStore } from '../adapters/__tests__/fresh-vocabulary-store';
import { ClaudeAdapter } from '../adapters/claude/claude.adapter';
import { CursorAcpAdapter } from '../adapters/cursor-acp/cursor-acp.adapter';
import { AgentAdapterRegistry } from './agent-adapter.registry';

function registry(): AgentAdapterRegistry {
  return new AgentAdapterRegistry([
    new ClaudeAdapter(),
    new CursorAcpAdapter({
      vocabularyStore: freshVocabularyStore(),
    }),
  ]);
}

describe('AgentAdapterRegistry', () => {
  it('resolves each registered kind to that CLI’s own adapter', () => {
    expect(registry().for('claude').getConfig().kind).toBe('claude');
    expect(registry().for('cursor-agent').getConfig().kind).toBe(
      'cursor-agent',
    );
  });

  it('lists every adapter it was given, keyed by the kind each declares', () => {
    expect([...registry().all().keys()]).toEqual(['claude', 'cursor-agent']);
  });

  it('names the shortest tool-call window of any adapter it holds, whichever kind holds it', () => {
    const claudeMs = new ClaudeAdapter().getConfig().mcp.toolCallDeadlineMs;
    const cursorMs = new CursorAcpAdapter({
      vocabularyStore: freshVocabularyStore(),
    }).getConfig().mcp.toolCallDeadlineMs;

    expect(cursorMs).toBeLessThan(claudeMs);
    expect(registry().shortestToolCallDeadlineMs()).toBe(cursorMs);
    expect(
      new AgentAdapterRegistry([
        new ClaudeAdapter(),
      ]).shortestToolCallDeadlineMs(),
    ).toBe(claudeMs);
  });

  it('THROWS on an unregistered kind instead of falling back to one', () => {
    // The whole reason this class exists: the five private dispatches it
    // replaced were `kind === 'claude' ? claude : cursor`, which silently
    // routes any future third kind to cursor. Entering this branch on purpose,
    // because a guard nothing tests is a guard a later cleanup deletes.
    expect(() => registry().for('gemini-cli' as AgentKind)).toThrow(
      /no adapter is registered for agent kind 'gemini-cli'/,
    );
  });

  it('refuses two adapters claiming one kind rather than keeping the last', () => {
    // A Map would silently drop the first of the pair, and every turn of that
    // CLI would then run on whichever adapter happened to be listed later.
    expect(
      () =>
        new AgentAdapterRegistry([new ClaudeAdapter(), new ClaudeAdapter()]),
    ).toThrow(/two adapters declare agent kind 'claude'/);
  });
});
