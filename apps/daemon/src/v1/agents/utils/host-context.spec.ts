import { describe, expect, it } from 'vitest';

import type { AgentEvent, AgentTurnInput } from '../adapters/adapter.types';
import {
  readHostContext,
  SessionContextDelivery,
  wrapHostContext,
} from './host-context';

const TURN: AgentTurnInput = { prompt: 'do the thing', cwd: '/proj' };

function compacted(
  parentToolUseId?: string,
  phase: 'finished' | 'failed' = 'finished',
): AgentEvent {
  return {
    type: 'context_compacted',
    phase,
    trigger: 'auto',
    preTokens: 900,
    postTokens: 90,
    ...(parentToolUseId === undefined ? {} : { parentToolUseId }),
  };
}

describe('wrapHostContext / readHostContext', () => {
  it('puts the block after the user’s words and reads the newest one back', () => {
    const text = `${wrapHostContext('old', 'FIRST')}\n\n${wrapHostContext('new', 'SECOND')}`;

    expect(text.startsWith('old')).toBe(true);
    expect(readHostContext(text)).toBe('SECOND');
    expect(readHostContext('no block here')).toBeNull();
  });
});

describe('SessionContextDelivery', () => {
  it('wraps the first turn and leaves the next one alone once delivered', () => {
    const delivery = new SessionContextDelivery(null, () => 'CONTEXT');

    const first = delivery.opening(TURN);
    delivery.delivered(first.context!);

    expect(first).toEqual({
      prompt: wrapHostContext('do the thing', 'CONTEXT'),
      context: 'CONTEXT',
    });
    expect(delivery.opening({ ...TURN, prompt: 'next' })).toEqual({
      prompt: 'next',
      context: null,
    });
  });

  it('owes the block until a turn that carried it opened', () => {
    const delivery = new SessionContextDelivery(null, () => 'CONTEXT');

    delivery.opening(TURN);

    expect(delivery.opening(TURN).context).toBe('CONTEXT');
  });

  it('sends nothing to a session that already holds the same block', () => {
    const delivery = new SessionContextDelivery('CONTEXT', () => 'CONTEXT');

    expect(delivery.opening(TURN)).toEqual({
      prompt: 'do the thing',
      context: null,
    });
  });

  it('sends a block whose text changed since the one held', () => {
    const delivery = new SessionContextDelivery('OLD', () => 'NEW');

    expect(delivery.opening(TURN).context).toBe('NEW');
  });

  it('owes the block again after a main-thread compaction, not a delegate’s', () => {
    const delivery = new SessionContextDelivery('CONTEXT', () => 'CONTEXT');

    delivery.observe(compacted('toolu_delegate'));
    expect(delivery.opening(TURN).context).toBeNull();

    delivery.observe(compacted(undefined, 'failed'));
    expect(delivery.opening(TURN).context).toBeNull();

    delivery.observe(compacted());
    expect(delivery.opening(TURN).context).toBe('CONTEXT');
  });

  it('sends nothing when the session has no context to carry', () => {
    const delivery = new SessionContextDelivery(null, () => '  ');

    expect(delivery.opening(TURN)).toEqual({
      prompt: 'do the thing',
      context: null,
    });
  });

  it.each<[string, Partial<AgentTurnInput>]>([
    ['a slash command', { prompt: '/compact' }],
    ['an internal probe', { internalProbe: true }],
    ['the command-list probe', { commandListProbe: true }],
    ['a prompt-less resume', { resumeOnly: true }],
    ['a prompt-cache warm-up', { promptCacheWarmup: true }],
    ['an empty prompt', { prompt: '  ' }],
  ])('holds the block back from %s', (_name, overrides) => {
    const delivery = new SessionContextDelivery(null, () => 'CONTEXT');
    const turn = { ...TURN, ...overrides };

    expect(delivery.opening(turn)).toEqual({
      prompt: turn.prompt,
      context: null,
    });
    expect(delivery.opening(TURN).context).toBe('CONTEXT');
  });

  it('carries the block on a prompt that names a path, which is no command', () => {
    const delivery = new SessionContextDelivery(null, () => 'CONTEXT');

    expect(
      delivery.opening({ ...TURN, prompt: '/Users/x/file.ts is broken' })
        .context,
    ).toBe('CONTEXT');
  });
});
