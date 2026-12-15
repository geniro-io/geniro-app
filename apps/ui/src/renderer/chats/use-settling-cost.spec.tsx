// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { IDLE_LIVE_STATE } from './live-text';
import {
  SETTLING_COST_MAX_MS,
  useSettlingCost,
  useSettlingLiveText,
} from './use-settling-cost';

interface Props {
  live: number;
  recorded: number | null;
  runId?: string;
  paused?: boolean;
}

/** The header's own sum. */
function Header({
  live,
  recorded,
  runId = 'r1',
  paused = false,
}: Props): React.JSX.Element {
  const cost = useSettlingCost(
    live > 0 ? { costUsd: live, estimatedCostUsd: live } : null,
    recorded,
    runId,
    paused,
  );
  return (
    <>{`${((recorded ?? 0) + (cost?.costUsd ?? 0)).toFixed(2)}|${(cost?.estimatedCostUsd ?? 0).toFixed(2)}`}</>
  );
}

/** Each owner's card: its own recorded part plus its own live part. */
function Cards({
  live,
  recorded,
}: {
  live: Record<string, number>;
  recorded: Record<string, number>;
}): React.JSX.Element {
  const plane = useSettlingLiveText(
    new Map(
      Object.entries(live).map(([key, spentCostUsd]) => [
        key,
        { ...IDLE_LIVE_STATE, text: 'hi', spentCostUsd },
      ]),
    ),
    (key) => recorded[key] ?? null,
    'r1',
    false,
  );
  return (
    <>
      {Object.keys(recorded)
        .map((key) => recorded[key]! + (plane.get(key)?.spentCostUsd ?? 0))
        .join(' ')}
    </>
  );
}

describe('a running cost until the recorded total has it', () => {
  let root: Root;
  let host: HTMLDivElement;

  beforeEach(() => {
    vi.useFakeTimers();
    host = document.createElement('div');
    root = createRoot(host);
  });
  afterEach(() => {
    act(() => root.unmount());
    vi.useRealTimers();
  });

  const draw = (node: React.JSX.Element): string => {
    act(() => root.render(node));
    return host.textContent ?? '';
  };
  const total = (props: Props): number =>
    Number(draw(<Header {...props} />).split('|')[0]);

  it('never shows less while a turn’s money moves onto its row, nor counts it twice', () => {
    expect(total({ live: 20, recorded: 158 })).toBe(178);
    expect(total({ live: 0, recorded: 158 })).toBe(178);
    expect(total({ live: 0, recorded: 178.4 })).toBe(178.4);
    expect(total({ live: 1, recorded: 178.4 })).toBe(179.4);
  });

  it('carries on from the next turn’s figure when that starts first', () => {
    total({ live: 20, recorded: 158 });
    total({ live: 0, recorded: 158 });
    expect(total({ live: 0.5, recorded: 158 })).toBe(178);
    expect(total({ live: 0.6, recorded: 178 })).toBe(178.6);
  });

  it('gives up only one agent’s part when one of two ends', () => {
    total({ live: 7, recorded: 10 });
    expect(total({ live: 3, recorded: 10 })).toBe(17);
    expect(total({ live: 3, recorded: 15 })).toBe(18);
  });

  it('keeps a lost connection’s figure until the total is read again', () => {
    total({ live: 20, recorded: 158 });
    total({ live: 0, recorded: 158, paused: true });
    act(() => {
      vi.advanceTimersByTime(SETTLING_COST_MAX_MS * 4);
    });
    expect(host.textContent).toContain('178.00');
    expect(total({ live: 0, recorded: 178 })).toBe(178);
  });

  it('lets a figure go that no recorded money replaced, and another thread’s at once', () => {
    total({ live: 20, recorded: 158 });
    expect(total({ live: 0, recorded: 158 })).toBe(178);
    act(() => {
      vi.advanceTimersByTime(SETTLING_COST_MAX_MS);
    });
    expect(host.textContent).toBe('158.00|0.00');

    total({ live: 20, recorded: 158 });
    expect(total({ live: 0, recorded: null, runId: 'r2' })).toBe(0);
  });

  it('keeps the estimated part marked while it waits', () => {
    draw(<Header live={20} recorded={158} />);
    expect(draw(<Header live={0} recorded={158} />)).toBe('178.00|20.00');
  });

  it('settles each card against its own total', () => {
    const recorded = { lead: 1, 'engineer::call-1': 2 };
    draw(
      <Cards live={{ lead: 3, 'engineer::call-1': 5 }} recorded={recorded} />,
    );
    expect(draw(<Cards live={{ lead: 4 }} recorded={recorded} />)).toBe('5 7');
    expect(
      draw(
        <Cards
          live={{ lead: 4 }}
          recorded={{ lead: 1, 'engineer::call-1': 7 }}
        />,
      ),
    ).toBe('5 7');
  });
});
