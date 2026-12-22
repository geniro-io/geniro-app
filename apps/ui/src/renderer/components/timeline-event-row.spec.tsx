// @vitest-environment jsdom
import { Play, ShieldAlert } from 'lucide-react';
import { act } from 'react';
import type { Root } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';

import { mountRoots } from '../__tests__/mount-into-document';
import {
  TimelineEventRow,
  type TimelineEventRowProps,
  type TimelineTone,
} from './timeline-event-row';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let container: HTMLDivElement | null = null;

const openRoot = mountRoots();

const AT = new Date('2026-11-17T11:58:00').toISOString();

/** Draws one row in a list, replacing any row drawn before. */
function draw(over: Partial<TimelineEventRowProps> = {}): HTMLElement {
  act(() => {
    root?.unmount();
  });
  container?.remove();
  ({ root, container } = openRoot());
  const props: TimelineEventRowProps = {
    icon: Play,
    tone: 'success',
    sentence: 'Billing export started',
    at: AT,
    ...over,
  };
  act(() => {
    root!.render(
      <ol>
        <TimelineEventRow {...props} />
      </ol>,
    );
  });
  return container;
}

function buttonNamed(el: HTMLElement, label: string): HTMLButtonElement {
  return el.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!;
}

describe('TimelineEventRow — activation', () => {
  it('exposes the activator under its activateLabel', () => {
    const el = draw({
      onActivate: vi.fn(),
      activateLabel: 'Show Billing export on the canvas',
    });

    expect(buttonNamed(el, 'Show Billing export on the canvas')).not.toBeNull();
  });

  it('calls onActivate once when the activator is pressed', () => {
    const onActivate = vi.fn();
    const el = draw({ onActivate, activateLabel: 'Show it' });

    act(() => {
      buttonNamed(el, 'Show it').click();
    });

    expect(onActivate).toHaveBeenCalledTimes(1);
  });

  it('does not call onActivate when an action in the row is pressed', () => {
    const onActivate = vi.fn();
    const onAction = vi.fn();
    const el = draw({
      onActivate,
      activateLabel: 'Show it',
      actions: (
        <button type="button" onClick={onAction}>
          Reply
        </button>
      ),
    });
    const reply = [...el.querySelectorAll<HTMLButtonElement>('button')].find(
      (button) => button.textContent === 'Reply',
    )!;

    act(() => {
      reply.click();
    });

    expect(onAction).toHaveBeenCalledTimes(1);
    expect(onActivate).not.toHaveBeenCalled();
  });

  it('is a plain list item with no button when it has no onActivate', () => {
    const el = draw();

    expect(el.querySelector('li')).not.toBeNull();
    expect(el.querySelector('button')).toBeNull();
  });
});

