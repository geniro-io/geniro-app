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
