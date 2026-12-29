// @vitest-environment jsdom
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { mountIntoDocument } from '../__tests__/mount-into-document';
import { CHAT_AGENT_KEY } from './agent-activity';
import { type MetricsInputs, useMetricsReading } from './thread-metrics';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const render = mountIntoDocument();

const NOTHING: MetricsInputs = {
  settledMs: 0,
  activeSpans: null,
  pausedSpans: [],
  workingSince: null,
  workingUntil: null,
  turnCount: 0,
  openTurns: [],
  costUsd: null,
  estimatedCostUsd: null,
  costedTurns: null,
};

function Readout(inputs: Partial<MetricsInputs>): React.JSX.Element {
  const { worked, spend, lines } = useMetricsReading({
    ...NOTHING,
    ...inputs,
  });
  return (
    <p title={lines?.join('\n')}>
      {[worked, spend].filter((part) => part !== null).join(' · ')}
    </p>
  );
}

const metrics = (el: HTMLElement): string => el.textContent ?? '';
const metricsTitle = (el: HTMLElement): string =>
  el.querySelector('p')?.title ?? '';

describe('how long this thread WORKED', () => {
  it('says NOTHING on the row for an unpriced thread, and why behind it', () => {
    const el = render(
      <Readout
        settledMs={252_000}
        turnCount={6}
        costUsd={null}
        costedTurns={0}
      />,
    );

    expect(metrics(el)).toContain('4m 12s');
    expect(metrics(el)).not.toContain('—');
    expect(metrics(el)).not.toContain('$');
    expect(metricsTitle(el)).toBe('Worked 4m 12s · 6 turns\nCost not reported');
  });

  it('claims nothing while the totals have simply not been read yet', () => {
    const el = render(
      <Readout
        settledMs={252_000}
        turnCount={6}
        costUsd={null}
        costedTurns={null}
      />,
    );

    expect(metrics(el)).not.toContain('—');
    expect(metricsTitle(el)).not.toContain('Cost');
  });

  it('shows the PRICE on a thread that reported one', () => {
    const el = render(
      <Readout
        settledMs={252_000}
        turnCount={6}
        costUsd={1.25}
        costedTurns={6}
      />,
    );

    expect(metrics(el)).toContain('$1.25');
    expect(metrics(el)).not.toContain('—');
    expect(metricsTitle(el)).toBe('Worked 4m 12s · 6 turns\nCost $1.25');
  });
});

describe('the worked total while a turn is in flight', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('keeps counting, second by second, instead of standing still', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-08-04T00:01:00Z'));
    const el = render(
      <Readout
        settledMs={600_000}
        turnCount={5}
        openTurns={[
          {
            agentKey: CHAT_AGENT_KEY,
            startedAt: Date.parse('2026-08-04T00:00:00.000Z'),
            parkedMs: 0,
            openSince: [],
          },
        ]}
      />,
    );

    expect(metrics(el)).toContain('11m 0s');

    act(() => {
      vi.advanceTimersByTime(30_000);
    });
    expect(metrics(el)).toContain('11m 30s');
  });

  it('counts the turn in flight in the tally its time is part of', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-08-04T00:01:00Z'));
    const el = render(
      <Readout
        settledMs={600_000}
        turnCount={5}
        openTurns={[
          {
            agentKey: CHAT_AGENT_KEY,
            startedAt: Date.parse('2026-08-04T00:00:00.000Z'),
            parkedMs: 0,
            openSince: [],
          },
        ]}
      />,
    );

    expect(metricsTitle(el)).toContain('· 6 turns');
  });

  it('freezes while the turn waits on the user, and never resumes late', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-08-04T00:01:00Z'));
    const el = render(
      <Readout
        settledMs={600_000}
        turnCount={5}
        openTurns={[
          {
            agentKey: CHAT_AGENT_KEY,
            startedAt: Date.parse('2026-08-04T00:00:00.000Z'),
            parkedMs: 0,
            openSince: [Date.parse('2026-08-04T00:00:20.000Z')],
          },
        ]}
      />,
    );

    expect(metrics(el)).toContain('10m 20s');

    act(() => {
      vi.advanceTimersByTime(120_000);
    });
    expect(metrics(el)).toContain('10m 20s');
  });

  it('freezes a TEAM’s clock while a card waits with nothing running, however many turns are open', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-08-04T00:01:00Z'));
    const T = Date.parse('2026-08-04T00:00:00.000Z');
    const el = render(
      <Readout
        turnCount={0}
        activeSpans={[]}
        pausedSpans={[{ startMs: T + 20_000, endMs: Number.POSITIVE_INFINITY }]}
        openTurns={[
          { agentKey: 'manager', startedAt: T, parkedMs: 0, openSince: [] },
          {
            agentKey: 'engineer',
            startedAt: T + 10_000,
            parkedMs: 0,
            openSince: [T + 20_000],
          },
        ]}
      />,
    );

    expect(metrics(el)).toBe('20s');

    act(() => {
      vi.advanceTimersByTime(3_600_000);
    });
    expect(metrics(el)).toBe('20s');
  });

  it('stands still once the run has no turn in flight', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-08-04T00:01:00Z'));
    const el = render(
      <Readout settledMs={600_000} turnCount={5} openTurns={[]} />,
    );

    expect(metrics(el)).toContain('10m 0s');
    act(() => {
      vi.advanceTimersByTime(120_000);
    });
    expect(metrics(el)).toContain('10m 0s');
  });

  it('shows a live figure for a first turn that has settled nothing yet', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-08-04T00:00:45Z'));
    const el = render(
      <Readout
        settledMs={0}
        turnCount={0}
        openTurns={[
          {
            agentKey: CHAT_AGENT_KEY,
            startedAt: Date.parse('2026-08-04T00:00:00.000Z'),
            parkedMs: 0,
            openSince: [],
          },
        ]}
      />,
    );

    expect(metrics(el)).toContain('45s');
    expect(metricsTitle(el)).not.toContain('turns');
  });
});

describe('what this thread SPENT', () => {
  it('states the thread total beside what it worked', () => {
    const el = render(
      <Readout settledMs={252_000} turnCount={6} costUsd={12.3456} />,
    );

    expect(metrics(el)).toContain('$12.35');
    expect(metrics(el)).toContain('4m 12s');
  });

  it('keeps a sub-cent thread out of the $0.00 trap', () => {
    const el = render(<Readout costUsd={0.0003} />);

    expect(el.textContent).toContain('$0.0003');
  });
});
