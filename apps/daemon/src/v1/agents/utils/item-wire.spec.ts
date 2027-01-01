import { describe, expect, it } from 'vitest';

import type { WireRow } from '../chat.types';
import { itemToWire } from './item-wire';

function row(kind: string, payload: Record<string, unknown>): WireRow {
  return {
    id: 'item-1',
    runId: 'run-1',
    memberId: 'orch',
    seq: 1,
    kind,
    role: null,
    payload: JSON.stringify(payload),
    createdAt: new Date(0),
    inCall: null,
  } as WireRow;
}

const BRIEF =
  'Независимая проверка PR #1055 (draft, fix/retry-strip-waiting-count-autopilot-start, SHA 6b763d2a03ad4b3bfa0352c3cf0e1a49f5b8acd4, база develop 9c156f8fd). Репо /Users/x/geniro-app.';

describe('itemToWire', () => {
  it('leaves out the copy of a later report the daemon keeps on the row that ends it', () => {
    const wire = itemToWire(
      row('turn_complete', {
        callId: 'call-1',
        laterReport: { status: 'ok', result: { text: 'the full report' } },
      }),
    );
    expect(wire.payload).toEqual({ callId: 'call-1' });
  });

  it('leaves out the profile folder the daemon keeps on a turn’s ending', () => {
    const wire = itemToWire(
      row('turn_complete', {
        stopReason: 'end_turn',
        turnAccount: {
          agentKind: 'claude',
          configDir: '/p/work',
          model: null,
        },
      }),
    );
    expect(wire.payload).toEqual({ stopReason: 'end_turn' });
  });

  it('serves a call written from its brief with the title the brief gives now', () => {
    const wire = itemToWire(
      row('call_started', {
        callId: 'call-1',
        message: BRIEF,
        title: 'Независимая проверка PR (draft,, SHA, база develop )',
        titleFromMessage: true,
      }),
    );
    expect(wire.payload).toMatchObject({
      title: 'Независимая проверка PR #1055 …',
      message: BRIEF,
    });
  });

  it('serves an older call stored with its first line the same way', () => {
    const wire = itemToWire(
      row('call_started', {
        callId: 'call-1',
        message: 'Language: Russian\nWork: review PR #1055',
        title: 'Language: Russian',
      }),
    );
    expect(wire.payload).toMatchObject({ title: 'Review PR #1055' });
  });

  it('keeps the title its caller wrote, and serves none for a brief of setup lines', () => {
    expect(
      itemToWire(
        row('call_started', { message: BRIEF, title: 'Check PR #1055' }),
      ).payload,
    ).toMatchObject({ title: 'Check PR #1055' });
    expect(
      itemToWire(
        row('call_started', {
          message: 'Language: Russian\nBranch: main',
          title: '',
          titleFromMessage: true,
        }),
      ).payload,
    ).toMatchObject({ title: null });
  });

  it('leaves the title of a row of another kind alone', () => {
    expect(
      itemToWire(row('system', { title: 'Language: Russian', message: 'x' }))
        .payload,
    ).toMatchObject({ title: 'Language: Russian' });
  });
});
