// @vitest-environment jsdom
import { act } from 'react';
import type { Root } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';

import { mountRoots } from '../../__tests__/mount-into-document';
import { SegmentedControl } from './segmented-control';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let container: HTMLDivElement | null = null;

const openRoot = mountRoots();

describe('SegmentedControl · phone', () => {
  it('lets a label wider than its share wrap instead of spilling onto its neighbour', () => {
    ({ root, container } = openRoot());
    act(() => {
      root!.render(
        <SegmentedControl
          ariaLabel="Agent writes"
          size="touch"
          options={[
            { id: 'direct', label: 'Saved at once' },
            { id: 'review', label: 'Wait for my review' },
            { id: 'off', label: 'Agents only read' },
          ]}
          value="direct"
          onSelect={vi.fn()}
        />,
      );
    });

    for (const segment of container.querySelectorAll('button')) {
      expect(segment.classList.contains('whitespace-normal')).toBe(true);
      expect(segment.classList.contains('whitespace-nowrap')).toBe(false);
      expect(segment.classList.contains('min-h-[26px]')).toBe(true);
    }
  });
});

describe('SegmentedControl · focus ring', () => {
  it('draws the focus ring inside each segment, where the scrolling track cannot clip it', () => {
    ({ root, container } = openRoot());
    act(() => {
      root!.render(
        <SegmentedControl
          ariaLabel="Period"
          options={[
            { id: 'day', label: 'Day' },
            { id: 'week', label: 'Week' },
          ]}
          value="day"
          onSelect={vi.fn()}
        />,
      );
    });
    const segments = [...container.querySelectorAll<HTMLElement>('button')];

    expect(segments).toHaveLength(2);
    for (const segment of segments) {
      expect(segment.classList.contains('focus-outline-inset')).toBe(true);
      expect(segment.classList.contains('focus-outline')).toBe(false);
    }
  });
});
