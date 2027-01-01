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

  it('serves a call with the title it was stored with, and null when that is empty', () => {
    const message = 'Language: Russian\nWork: review PR #1055';
    expect(
      itemToWire(row('call_started', { message, title: 'Check PR #1055' }))
        .payload,
    ).toMatchObject({ title: 'Check PR #1055' });
    expect(
      itemToWire(row('call_started', { message, title: '' })).payload,
    ).toMatchObject({ title: null });
  });

  it('leaves the title of a row of another kind alone', () => {
    expect(
      itemToWire(row('system', { title: 'Language: Russian', message: 'x' }))
        .payload,
    ).toMatchObject({ title: 'Language: Russian' });
  });
});
