import { describe, expect, it } from 'vitest';

import { isPlainNoteRow, readSystemRowView } from './system-row-view';

describe('readSystemRowView', () => {
  it('reads a goal event as its own plain line, and a broken one as the daemon’s message', () => {
    const payload = {
      severity: 'info',
      message: 'Check passed — All tests pass',
      goalEvent: {
        kind: 'check_passed',
        goalIds: ['g1'],
        title: 'Check passed',
        detail: 'All tests pass',
      },
    };
    expect(readSystemRowView(payload)).toEqual({
      kind: 'goal-event',
      event: {
        kind: 'check_passed',
        title: 'Check passed',
        detail: 'All tests pass',
      },
    });
    expect(isPlainNoteRow({ kind: 'system', payload })).toBe(true);
    expect(
      readSystemRowView({ ...payload, goalEvent: { kind: 'exploded' } }),
    ).toMatchObject({ kind: 'info-note', message: payload.message });
  });

  it.each(['user', 'time'])(
    'reads what the user allowed chats as given, and as over by the %s',
    (by) => {
      const row = { severity: 'info', message: 'permission' };
      expect(
        readSystemRowView({
          ...row,
          permissionGiven: { threads: 2, until: '2027-01-01T09:19:00.000Z' },
        }),
      ).toMatchObject({ kind: 'permission-given', given: { threads: 2 } });
      expect(
        readSystemRowView({
          ...row,
          permissionEnded: {
            threads: 1,
            title: 'Billing',
            by,
            unheard: by === 'time',
          },
        }),
      ).toEqual({
        kind: 'permission-ended',
        ended: {
          threads: 1,
          title: 'Billing',
          by,
          unheard: by === 'time',
        },
      });
    },
  );

  it('draws nothing for a row with no message', () => {
    expect(readSystemRowView({ severity: 'info' })).toEqual({ kind: 'empty' });
  });

  it('reads a settings notice as the settings card', () => {
    expect(
      readSystemRowView({
        severity: 'info',
        message: 'A Geniro update is available',
        woke: false,
        settingsNotice: {
          noticeId: 'n1',
          kind: 'app-update',
          key: 'app-update',
        },
      }),
    ).toMatchObject({
      kind: 'settings-notice',
      row: { noticeId: 'n1', kind: 'app-update' },
    });
  });

  it('reads a row naming servers as the MCP notes', () => {
    expect(
      readSystemRowView({
        severity: 'info',
        message: 'Some servers need you',
        mcpNotes: [{ server: 'linear', copy: null, reason: 'not signed in' }],
      }),
    ).toMatchObject({ kind: 'mcp-notes', message: 'Some servers need you' });
  });

  it('reads a row about messages from other threads as a thread row', () => {
    expect(
      readSystemRowView({
        severity: 'info',
        message: 'Message from Pelican: hi',
        threadMessages: [
          {
            id: 'm1',
            fromRunId: 'r-pelican',
            fromTitle: 'Pelican',
            fromMember: null,
            text: 'hi',
          },
        ],
      }),
    ).toMatchObject({ kind: 'thread', row: { kind: 'received' } });
  });

  it('reads what an agent call did as agent-call events', () => {
    expect(
      readSystemRowView({
        severity: 'info',
        message: 'Ada asked a question.',
        wake: [{ callId: 'call-1', callee: 'Ada', reason: 'asked' }],
      }),
    ).toMatchObject({ kind: 'agent-call' });
  });

  it('reads a monitor notice as a monitor', () => {
    expect(
      readSystemRowView({
        severity: 'info',
        message: 'PR #1 · monitor m1.',
        monitors: [
          {
            id: 'm1',
            description: 'PR #1',
            event: 'batch',
            lines: ['checks green'],
            omitted: 0,
          },
        ],
      }),
    ).toMatchObject({ kind: 'monitor' });
  });

  it('reads a compaction as a compaction, ahead of its info level', () => {
    expect(
      readSystemRowView({
        severity: 'info',
        message: 'Conversation compacted.',
        compaction: { preTokens: 120000, postTokens: 8000, trigger: 'auto' },
      }),
    ).toMatchObject({ kind: 'compaction', message: 'Conversation compacted.' });
  });

  it('reads text the CLI wrote as a CLI note, whatever its severity', () => {
    expect(
      readSystemRowView({
        origin: 'cli',
        severity: 'info',
        message: 'Compacting the notes',
      }),
    ).toEqual({ kind: 'cli-note', message: 'Compacting the notes' });
  });

  it('reads a daemon info notice as an info note', () => {
    expect(
      readSystemRowView({
        severity: 'info',
        message: 'A script call finished',
      }),
    ).toEqual({ kind: 'info-note', message: 'A script call finished' });
  });

  it('reads a daemon info notice that names its kind as a quiet system line', () => {
    const row = {
      severity: 'info',
      caption: 'MCP servers still starting',
      message: 'their tools are missing from this turn: claude.ai Linear.',
    };

    expect(readSystemRowView(row)).toEqual({
      kind: 'system-line',
      caption: 'MCP servers still starting',
      message: 'their tools are missing from this turn: claude.ai Linear.',
    });
    expect(isPlainNoteRow({ kind: 'system', payload: row })).toBe(true);
  });

  it('never lets text the CLI wrote caption itself as a system line', () => {
    expect(
      readSystemRowView({
        origin: 'cli',
        severity: 'info',
        caption: 'MCP servers still starting',
        message: 'Compacting the notes',
      }),
    ).toEqual({ kind: 'cli-note', message: 'Compacting the notes' });
  });

  it('reads a degrade as a warning, captioned by the producer or "not applied"', () => {
    expect(
      readSystemRowView({
        severity: 'warning',
        message: 'Effort max is not offered',
      }),
    ).toEqual({
      kind: 'warning',
      message: 'Effort max is not offered',
      caption: 'not applied',
    });
    expect(
      readSystemRowView({
        severity: 'warning',
        caption: 'request retried',
        message: 'Retrying the request',
      }),
    ).toEqual({
      kind: 'warning',
      message: 'Retrying the request',
      caption: 'request retried',
    });
  });

  it('reads a row with no severity as a failure advisory', () => {
    expect(
      readSystemRowView({ message: 'The daemon could not save a row' }),
    ).toEqual({ kind: 'failure', message: 'The daemon could not save a row' });
  });

  it('reads a late script result that opened a turn as a divider naming its tools', () => {
    const row = {
      severity: 'info',
      message:
        'geniro.call_agent finished after the script stopped waiting — its result (1 KB) went to the agent.',
      woke: true,
      lateResult: true,
      lateResultTools: ['call_agent'],
    };

    expect(readSystemRowView(row)).toEqual({
      kind: 'late-result',
      tools: ['call_agent'],
    });
    expect(isPlainNoteRow({ kind: 'system', payload: row })).toBe(true);
  });

  it('keeps a late script result that only joined a turn a plain note', () => {
    expect(
      readSystemRowView({
        severity: 'info',
        message: 'geniro.call_agent finished',
        woke: false,
        lateResult: true,
      }),
    ).toEqual({ kind: 'info-note', message: 'geniro.call_agent finished' });
  });
});

describe('a saved agent that joins a run', () => {
  it('is a plain note of its own, never drawn as a warning under another agent', () => {
    const payload = {
      severity: 'info',
      message: 'Rosa joined this chat, added by Ada',
      agentJoined: {
        memberId: 'rosa',
        agentId: 'rosa',
        phase: 'joined',
        by: 'agent',
      },
    };

    expect(readSystemRowView(payload)).toMatchObject({
      kind: 'agent-joined',
      joined: { memberId: 'rosa', agentId: 'rosa', phase: 'joined' },
    });
    expect(isPlainNoteRow({ kind: 'system', payload })).toBe(true);
  });
});
