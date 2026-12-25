// @vitest-environment jsdom
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { mountIntoDocument } from '../__tests__/mount-into-document';
import { stubFocusVisible } from '../__tests__/stub-focus-visible';
import { stubTopLayer } from '../__tests__/stub-top-layer';
import { POPOVER_PANEL_SELECTOR } from '../components/ui/popover';
import { AudiencePick } from './member-pick';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const render = mountIntoDocument();

describe('AudiencePick — focus', () => {
  let focusVisible: ReturnType<typeof stubFocusVisible>;
  let topLayer: ReturnType<typeof stubTopLayer>;
  beforeEach(() => {
    focusVisible = stubFocusVisible();
    topLayer = stubTopLayer();
  });
  afterEach(() => {
    focusVisible.restore();
    topLayer.restore();
  });

  function open(afterKey: boolean): HTMLButtonElement {
    const el = render(
      <AudiencePick
        members={[{ id: 'm1', name: 'Lead' }]}
        audience="everyone"
        onChange={vi.fn()}
      />,
    );
    const trigger = el.querySelector<HTMLButtonElement>(
      'button[aria-haspopup="dialog"]',
    )!;
    trigger.focus();
    focusVisible.afterKey(afterKey);
    act(() => {
      trigger.click();
    });
    return trigger;
  }

  it('moves focus into the panel when the keyboard opened it', () => {
    const trigger = open(true);

    expect(document.activeElement).not.toBe(trigger);
    expect(
      document.activeElement?.closest(POPOVER_PANEL_SELECTOR),
    ).not.toBeNull();
  });

  it('leaves focus on the trigger when a press opened it', () => {
    const trigger = open(false);

    expect(document.activeElement).toBe(trigger);
  });
});

describe('AudiencePick — who the chip names', () => {
  it('names every member picked on as many lines as they take, cutting none', () => {
    const el = render(
      <AudiencePick
        members={[
          { id: 'm1', name: 'Nick Fury · Manager' },
          { id: 'm2', name: 'Doctor Strange · Researcher' },
        ]}
        audience={['m1', 'm2']}
        onChange={vi.fn()}
      />,
    );
    const trigger = el.querySelector('button[aria-haspopup="dialog"]')!;

    expect(trigger.textContent).toContain(
      'Nick Fury · Manager, Doctor Strange · Researcher',
    );
    expect(trigger.classList.contains('whitespace-normal')).toBe(true);
    expect(trigger.classList.contains('whitespace-nowrap')).toBe(false);
    expect(trigger.querySelector('.truncate')).toBeNull();
  });
});
