import { type ItemKind } from '../../runs/runs.types';
import { type ItemWire } from '../chat.types';

export function wireItem(runId: string, seq: number): ItemWire {
  return {
    id: `i-${seq}`,
    runId,
    memberId: null,
    seq,
    kind: 'message',
    role: 'assistant',
    payload: { text: 'hi' },
    createdAt: new Date(0).toISOString(),
  };
}

export function timedWireItem(
  seq: number,
  kind: ItemKind,
  payload: unknown,
): ItemWire {
  return {
    id: `i${seq}`,
    runId: 'run',
    memberId: null,
    seq,
    kind,
    role: null,
    payload,
    createdAt: new Date(seq * 1000).toISOString(),
  };
}
