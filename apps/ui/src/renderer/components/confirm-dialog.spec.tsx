// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { pastDoubleTap } from '../__tests__/changed-question';
import { ConfirmDialog } from './confirm-dialog';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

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

type Props = React.ComponentProps<typeof ConfirmDialog>;

function render(props: Partial<Props> = {}): void {
  act(() => {
    root.render(
      <ConfirmDialog
        open={props.open ?? true}
        busy={props.busy ?? false}
        error={props.error ?? null}
        title={props.title ?? 'Delete team'}
        confirmLabel={props.confirmLabel ?? 'Delete'}
        asks={props.asks}
        confirmVariant={props.confirmVariant}
        pinActions={props.pinActions}
        busyLabel={props.busyLabel ?? 'Deleting…'}
        onCancel={props.onCancel ?? vi.fn()}
        onConfirm={props.onConfirm ?? vi.fn()}>
        {props.children ?? 'Delete Review Team permanently?'}
      </ConfirmDialog>,
    );
  });
}

/** Buttons live in the dialog portalled into document.body. */
function button(label: string): HTMLButtonElement {
  const found = [
    ...document.body.querySelectorAll<HTMLButtonElement>('button'),
  ].find(
    (el) => (el.getAttribute('aria-label') ?? el.textContent)?.trim() === label,
  );
  if (!found) {
    throw new Error(`no "${label}" button (saw: ${document.body.textContent})`);
  }
  return found;
}

function click(el: HTMLElement): void {
  act(() => {
    el.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  });
}

describe('ConfirmDialog', () => {
  it('stands Cancel and the confirm button 44px tall on a phone, 28px from sm up', () => {
    render();

    for (const label of ['Cancel', 'Delete']) {
      const names = button(label).className.split(/\s+/);
      expect(names, label).toContain('h-control');
      expect(names, label).toContain('max-sm:h-touch');
    }
  });

  it('fires the action only on the destructive button', () => {
    const onConfirm = vi.fn();
    const onCancel = vi.fn();
    render({ onConfirm, onCancel });

    click(button('Cancel'));
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onConfirm).not.toHaveBeenCalled();

    click(button('Delete'));
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it('locks both buttons while the action is in flight', () => {
    const onConfirm = vi.fn();
    const onCancel = vi.fn();
    render({ busy: true, onConfirm, onCancel });

    expect(button('Deleting…').getAttribute('aria-disabled')).toBe('true');
    expect(button('Cancel').disabled).toBe(true);
    click(button('Deleting…'));
    click(button('Cancel'));
    expect(onConfirm).not.toHaveBeenCalled();
    expect(onCancel).not.toHaveBeenCalled();
  });

  it('ignores Escape while busy, so a half-done delete keeps its dialog', () => {
    const onCancel = vi.fn();
    render({ busy: true, onCancel });
    act(() => {
      document.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
      );
    });
    expect(onCancel).not.toHaveBeenCalled();
  });

  describe('when the question changes under the press that answered the first', () => {
    const FIRST = 'Delete task';
    const SECOND = 'Stop the agent and delete';

    /** The first question answered, and the second one asked in its place. */
    function changeQuestion(onConfirm: () => void): void {
      render({ confirmLabel: FIRST, onConfirm });
      act(() => button(FIRST).focus());
      click(button(FIRST));
      render({ confirmLabel: FIRST, busy: true, onConfirm });
      render({ confirmLabel: SECOND, busy: true, onConfirm });
      render({ confirmLabel: SECOND, onConfirm });
    }

    const enter = (repeat: boolean): KeyboardEvent => {
      const event = new KeyboardEvent('keydown', {
        key: 'Enter',
        repeat,
        bubbles: true,
        cancelable: true,
      });
      act(() => {
        document.activeElement!.dispatchEvent(event);
      });
      return event;
    };

    it('stands on Cancel and lets the held key press nothing until it is pressed anew', () => {
      changeQuestion(vi.fn());

      expect(document.activeElement).toBe(button('Cancel'));
      expect(enter(true).defaultPrevented).toBe(true);
      expect(enter(true).defaultPrevented).toBe(true);
      expect(enter(false).defaultPrevented).toBe(false);
    });

    it('takes the second tap of a double tap for no answer, and a later press for one', async () => {
      const onConfirm = vi.fn();
      changeQuestion(onConfirm);

      onConfirm.mockClear();
      click(button(SECOND));
      expect(onConfirm).not.toHaveBeenCalled();

      await pastDoubleTap();
      act(() => {
        button(SECOND).dispatchEvent(
          new MouseEvent('click', { bubbles: true, detail: 2 }),
        );
      });
      expect(onConfirm).not.toHaveBeenCalled();

      click(button(SECOND));
      expect(onConfirm).toHaveBeenCalledTimes(1);
    });

    it.each<[string, Partial<Props>, Partial<Props>]>([
      ['title', { title: 'Delete “A”?' }, { title: 'Delete “B”?' }],
      ['text', { children: 'One goes.' }, { children: 'Two go.' }],
      ['subject alone', { asks: 'rev 1' }, { asks: 'rev 2' }],
      [
        'label of a confirm that destroys nothing',
        { confirmLabel: 'Archive', confirmVariant: 'default' },
        { confirmLabel: 'Stop & archive', confirmVariant: 'default' },
      ],
    ])('asks anew when its %s changes', async (_what, before, after) => {
      const onConfirm = vi.fn();
      const label = after.confirmLabel ?? 'Delete';
      render({ ...before, onConfirm });
      const confirm = button(before.confirmLabel ?? 'Delete');
      act(() => confirm.focus());
      click(confirm);
      render({ ...before, busy: true, onConfirm });
      render({ ...after, error: 'It changed meanwhile.', onConfirm });

      expect(document.activeElement).toBe(button('Cancel'));
      expect(enter(true).defaultPrevented).toBe(true);
      click(button(label));
      expect(onConfirm).toHaveBeenCalledTimes(1);

      await pastDoubleTap();
      click(button(label));
      expect(onConfirm).toHaveBeenCalledTimes(2);
    });

    it('keeps the focus for another try when the same question failed', () => {
      const onConfirm = vi.fn();
      render({ asks: 'rev 1', onConfirm });
      act(() => button('Delete').focus());
      click(button('Delete'));
      render({ asks: 'rev 1', busy: true, onConfirm });
      render({ asks: 'rev 1', error: 'The disk is full.', onConfirm });

      expect(document.activeElement).toBe(button('Delete'));
      click(button('Delete'));
      expect(onConfirm).toHaveBeenCalledTimes(2);
    });

    it('leaves the focus where it is when it is not on the destructive button', () => {
      const children = <input aria-label="Name" />;
      render({ confirmLabel: FIRST, children });
      const field = document.body.querySelector<HTMLInputElement>(
        'input[aria-label="Name"]',
      )!;
      act(() => field.focus());

      render({ confirmLabel: SECOND, children });

      expect(document.activeElement).toBe(field);
    });
  });

  it('holds the error over buttons that stay in sight while a tall question scrolls', () => {
    render({ error: 'Nothing was stopped', pinActions: true });

    const footer = button('Delete').parentElement;
    expect(footer?.classList).toContain('sticky');
    expect(footer?.querySelector('[role="alert"]')?.textContent).toBe(
      'Nothing was stopped',
    );
    expect(document.body.querySelectorAll('[role="alert"]')).toHaveLength(1);
  });

  it('keeps a failed action visible instead of pretending it worked', () => {
    render({ error: 'ENOENT: no such file' });
    expect(
      document.body.querySelector('[role="alert"]')?.textContent,
    ).toContain('ENOENT: no such file');
    expect(button('Delete')).toBeTruthy();
  });
});
