// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  createSendTracer,
  daemonSendTracer,
  pressTraceOf,
  runBusyTraceOf,
  SEND_TRACE_LIMIT,
  SEND_TRACE_TTL_MS,
  type SendTracer,
} from './send-trace';

const PRESSED_AT = '2026-12-12T10:00:00.000Z';

interface Harness {
  tracer: SendTracer;
  logs: { message: string; context: Record<string, string> }[];
  clock: { now: number };
  frames: (() => void)[];
  hidden: Set<Element>;
  flush: () => void;
}

function harness(): Harness {
  const logs: Harness['logs'] = [];
  const clock = { now: 1_000 };
  const frames: (() => void)[] = [];
  const hidden = new Set<Element>();
  const tracer = createSendTracer({
    log: (message, context) => logs.push({ message, context }),
    now: () => clock.now,
    frame: (run) => frames.push(run),
    root: () => document,
    visible: (element) => !hidden.has(element),
  });
  const flush = (): void => {
    tracer.committed();
    for (const run of frames.splice(0)) {
      run();
    }
  };
  return { tracer, logs, clock, frames, hidden, flush };
}

function press(tracer: SendTracer, clientMessageId: string): void {
  tracer.press({
    runId: 'run-1',
    clientMessageId,
    trace: pressTraceOf(PRESSED_AT, {
      action: 'queue',
      rule: 'agent-working',
      kickDrain: false,
    }),
    surface: 'chat',
    client: 'phone',
  });
}

function addRow(attribute: string, value: string): HTMLElement {
  const row = document.createElement('div');
  row.setAttribute(attribute, value);
  row.textContent = 'secret words the user typed';
  document.body.append(row);
  return row;
}

const painted = (h: Harness) =>
  h.logs.filter((entry) => entry.message === 'chat send painted');

afterEach(() => {
  document.body.replaceChildren();
});

describe('pressTraceOf', () => {
  it('states the composer decision with its rule and drain kick', () => {
    expect(pressTraceOf(PRESSED_AT, { action: 'send' })).toEqual({
      pressedAt: PRESSED_AT,
      decision: 'send',
      rule: null,
      drainKicked: false,
    });
    expect(
      pressTraceOf(PRESSED_AT, {
        action: 'queue',
        rule: 'behind-queue',
        kickDrain: true,
      }),
    ).toEqual({
      pressedAt: PRESSED_AT,
      decision: 'queue',
      rule: 'behind-queue',
      drainKicked: true,
    });
    expect(runBusyTraceOf(PRESSED_AT)).toEqual({
      pressedAt: PRESSED_AT,
      decision: 'queue',
      rule: 'run-busy',
      drainKicked: true,
    });
  });
});

describe('createSendTracer', () => {
  it('logs one press line naming the decision and never the message', () => {
    const h = harness();
    press(h.tracer, 'cm-1');

    expect(h.logs).toEqual([
      {
        message: 'chat send pressed',
        context: {
          runId: 'run-1',
          clientMessageId: 'cm-1',
          decision: 'queue',
          rule: 'agent-working',
          drainKicked: 'false',
          surface: 'chat',
          client: 'phone',
        },
      },
    ]);
  });

  it('logs the queue row once, with the time from the press to its first frame on screen', () => {
    const h = harness();
    press(h.tracer, 'cm-1');
    h.flush();
    expect(painted(h)).toEqual([]);

    addRow('data-queued-client-id', 'cm-1');
    h.clock.now = 1_250;
    h.flush();
    h.flush();

    expect(painted(h)).toEqual([
      {
        message: 'chat send painted',
        context: {
          runId: 'run-1',
          clientMessageId: 'cm-1',
          what: 'queue-row',
          msFromPress: '250',
        },
      },
    ]);
    expect(JSON.stringify(h.logs)).not.toContain('secret words');
  });

  it('asks for one frame however many commits land before it', () => {
    const h = harness();
    press(h.tracer, 'cm-1');
    h.tracer.committed();
    h.tracer.committed();

    expect(h.frames).toHaveLength(1);
  });

  it('dates the bubble by when its row first showed, even when the send answers after it', () => {
    const h = harness();
    press(h.tracer, 'cm-1');
    addRow('data-user-item-id', 'item-9');
    h.clock.now = 1_400;
    h.flush();
    expect(painted(h)).toEqual([]);

    h.clock.now = 1_900;
    h.tracer.delivered('cm-1', 'item-9');

    expect(painted(h).map((entry) => entry.context)).toEqual([
      {
        runId: 'run-1',
        clientMessageId: 'cm-1',
        what: 'bubble',
        msFromPress: '400',
      },
    ]);
  });

  it('logs the bubble on the frame it first shows when the send answered first', () => {
    const h = harness();
    press(h.tracer, 'cm-1');
    h.tracer.delivered('cm-1', 'item-9');
    h.flush();
    expect(painted(h)).toEqual([]);

    addRow('data-user-item-id', 'item-9');
    h.clock.now = 61_000;
    h.flush();

    expect(painted(h).map((entry) => entry.context.msFromPress)).toEqual([
      '60000',
    ]);
  });

  it('does not count a row that is in the page but not on screen', () => {
    const h = harness();
    press(h.tracer, 'cm-1');
    const row = addRow('data-queued-client-id', 'cm-1');
    h.hidden.add(row);
    h.flush();
    expect(painted(h)).toEqual([]);

    h.hidden.delete(row);
    h.flush();
    expect(painted(h).map((entry) => entry.context.what)).toEqual([
      'queue-row',
    ]);
  });

  it('drops a press that never shows within its window', () => {
    const h = harness();
    press(h.tracer, 'cm-1');
    h.clock.now += SEND_TRACE_TTL_MS + 1;
    addRow('data-queued-client-id', 'cm-1');
    h.flush();

    expect(painted(h)).toEqual([]);
  });

  it('keeps at most its limit of presses, dropping the oldest', () => {
    const h = harness();
    for (let index = 0; index <= SEND_TRACE_LIMIT; index += 1) {
      press(h.tracer, `cm-${index}`);
    }
    addRow('data-queued-client-id', 'cm-0');
    addRow('data-queued-client-id', `cm-${SEND_TRACE_LIMIT}`);
    h.flush();

    expect(painted(h).map((entry) => entry.context.clientMessageId)).toEqual([
      `cm-${SEND_TRACE_LIMIT}`,
    ]);
  });

  it('ignores a delivery it holds no press for', () => {
    const h = harness();
    addRow('data-user-item-id', 'item-9');
    h.flush();
    h.tracer.delivered('cm-unknown', 'item-9');

    expect(h.logs).toEqual([]);
  });
});

describe('daemonSendTracer', () => {
  it('sends the press line as info, after the press, and a refused write never reaches the send', async () => {
    const recordUiLog = vi.fn(() => {
      throw new Error('daemon gone');
    });
    const tracer = daemonSendTracer({
      diagnostics: { recordUiLog } as never,
    });

    expect(() => press(tracer, 'cm-1')).not.toThrow();
    expect(recordUiLog).not.toHaveBeenCalled();
    await Promise.resolve();
    await Promise.resolve();

    expect(recordUiLog).toHaveBeenCalledWith({
      uiLogDto: expect.objectContaining({
        level: 'info',
        message: 'chat send pressed',
      }),
    });
  });
});
