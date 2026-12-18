// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { type CallStep, CallSteps, SENT_WAITS_FOR_STEP } from './call-expanded';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const TOOL: CallStep = {
  id: 'tool-1',
  seq: 1,
  kind: 'tool',
  tool: 'Bash',
  text: 'agent-browser click e34',
  at: '2026-12-18T12:00:00.000Z',
  payload: { name: 'Bash', input: { command: 'agent-browser click e34' } },
};
const SENT: CallStep = {
  id: 'sent-1',
  seq: 2,
  kind: 'sent',
  text: '?',
  at: '2026-12-18T12:01:00.000Z',
};

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

function waits(running: ReadonlySet<string>, steps: CallStep[]): string | null {
  act(() =>
    root.render(
      <CallSteps
        steps={steps}
        folded={false}
        memoryKey="call:b-1:steps"
        runningCalls={running}
        lastOutputAt={null}
      />,
    ),
  );
  return (
    container.querySelector('[data-slot="call-step-waits"]')?.textContent ??
    null
  );
}

describe('a message sent to a callee busy in a step', () => {
  it('says it reaches the callee when its current step ends', () => {
    expect(waits(new Set(['tool-1']), [TOOL, SENT])).toBe(
      `· ${SENT_WAITS_FOR_STEP}`,
    );
  });

  it('says nothing once no step of the callee runs, or once the callee answered after it', () => {
    expect(waits(new Set(), [TOOL, SENT])).toBeNull();
    const reply: CallStep = {
      id: 'msg-1',
      seq: 3,
      kind: 'message',
      text: 'Still clicking.',
      at: '2026-12-18T12:02:00.000Z',
    };
    expect(waits(new Set(['tool-1']), [TOOL, SENT, reply])).toBeNull();
  });
});
