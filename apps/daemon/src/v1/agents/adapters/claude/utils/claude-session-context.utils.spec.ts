import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { tempDir } from '../../../__tests__/temp-dir';
import { wrapHostContext } from '../../../utils/host-context';
import {
  CLAUDE_SESSION_CONTEXT_SCAN_CHUNK_BYTES,
  CLAUDE_SESSION_CONTEXT_SCAN_MAX_BYTES,
} from '../claude.const';
import {
  heldSessionContext,
  hostContextDocument,
} from './claude-session-context.utils';
import { claudeProjectDirName } from './claude-sessions.utils';

const SESSION = '0f1e2d3c-4b5a-4968-8776-655443322110';
const CWD = '/work/repo';

function profileWith(lines: unknown[]): string {
  const profile = tempDir('claude-held-context-');
  const dir = join(profile, 'projects', claudeProjectDirName(CWD));
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    join(dir, `${SESSION}.jsonl`),
    lines.map((line) => JSON.stringify(line)).join('\n') + '\n',
  );
  return profile;
}

function user(content: unknown): unknown {
  return { type: 'user', message: { role: 'user', content } };
}

const BOUNDARY = { type: 'system', subtype: 'compact_boundary' };

describe('heldSessionContext', () => {
  it('reads the newest block a user message carried', () => {
    const profile = profileWith([
      user([{ type: 'text', text: wrapHostContext('first', 'OLD') }]),
      user(wrapHostContext('later', 'NEW')),
      {
        type: 'assistant',
        message: { content: [{ type: 'text', text: 'ok' }] },
      },
    ]);

    expect(heldSessionContext(profile, SESSION, CWD)).toBe('NEW');
  });

  it('reads the block the adapter now sends as a document beside the words, over an older one inside them', () => {
    const profile = profileWith([
      user([{ type: 'text', text: wrapHostContext('first', 'OLD') }]),
      user([{ type: 'text', text: 'later' }, hostContextDocument('NEW')]),
    ]);

    expect(heldSessionContext(profile, SESSION, CWD)).toBe('NEW');
  });

  it('reads nothing held once a compaction came after the block', () => {
    const profile = profileWith([
      user(wrapHostContext('first', 'CONTEXT')),
      BOUNDARY,
      user('the summary'),
    ]);

    expect(heldSessionContext(profile, SESSION, CWD)).toBeNull();
  });

  it('reads the block sent after the last compaction', () => {
    const profile = profileWith([
      user(wrapHostContext('first', 'OLD')),
      BOUNDARY,
      user(wrapHostContext('after', 'AGAIN')),
    ]);

    expect(heldSessionContext(profile, SESSION, CWD)).toBe('AGAIN');
  });

  it('ignores a block quoted in a tool result or an assistant message', () => {
    const quoted = wrapHostContext('', 'QUOTED');
    const profile = profileWith([
      user(wrapHostContext('first', 'REAL')),
      {
        type: 'assistant',
        message: { content: [{ type: 'text', text: quoted }] },
      },
      user([{ type: 'tool_result', tool_use_id: 't1', content: quoted }]),
    ]);

    expect(heldSessionContext(profile, SESSION, CWD)).toBe('REAL');
  });

  it('finds a block whose line straddles a read chunk', () => {
    const filler = 'x'.repeat(CLAUDE_SESSION_CONTEXT_SCAN_CHUNK_BYTES);
    const profile = profileWith([
      user(wrapHostContext(filler, 'SPLIT')),
      {
        type: 'assistant',
        message: { content: [{ type: 'text', text: filler }] },
      },
    ]);

    expect(heldSessionContext(profile, SESSION, CWD)).toBe('SPLIT');
  });

  it('reads no further back than its cap, which re-sends the block', () => {
    const filler = 'x'.repeat(CLAUDE_SESSION_CONTEXT_SCAN_MAX_BYTES);
    const beyond = profileWith([
      user(wrapHostContext('first', 'TOO OLD')),
      {
        type: 'assistant',
        message: { content: [{ type: 'text', text: filler }] },
      },
    ]);
    const within = profileWith([
      {
        type: 'assistant',
        message: { content: [{ type: 'text', text: filler }] },
      },
      user(wrapHostContext('later', 'RECENT')),
    ]);

    expect(heldSessionContext(beyond, SESSION, CWD)).toBeNull();
    expect(heldSessionContext(within, SESSION, CWD)).toBe('RECENT');
  });

  it('reads nothing from a missing transcript or an unsafe session id', () => {
    const profile = profileWith([user(wrapHostContext('first', 'CONTEXT'))]);

    expect(
      heldSessionContext(profile, 'b1f2c3d4-0000-4000-8000-000000000000', CWD),
    ).toBeNull();
    expect(heldSessionContext(profile, '../escape', CWD)).toBeNull();
  });
});
