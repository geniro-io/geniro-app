// @vitest-environment jsdom
import { act } from 'react';
import type { Root } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';

import { mountRoots } from '../__tests__/mount-into-document';
import { Dialog } from '../components/ui/dialog';
import { LabelEditor } from './label-editor';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let container: HTMLDivElement | null = null;

const openRoot = mountRoots();

function editor(
  labels: string[],
  suggestions: readonly string[] = [],
): {
  el: HTMLDivElement;
  onChange: ReturnType<typeof vi.fn>;
} {
  const onChange = vi.fn();
  ({ root, container } = openRoot());
  act(() => {
    root!.render(
      <LabelEditor
        labels={labels}
        suggestions={suggestions}
        onChange={onChange}
      />,
    );
  });
  return { el: container, onChange };
}

const addButton = (el: HTMLElement): HTMLButtonElement =>
  [...el.querySelectorAll('button')].find((node) =>
    (node.textContent ?? '').includes('Label'),
  ) as HTMLButtonElement;

const field = (el: HTMLElement): HTMLInputElement =>
  el.querySelector('input[aria-label="New label"]') as HTMLInputElement;

function type(input: HTMLInputElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(
    HTMLInputElement.prototype,
    'value',
  )?.set;
  setter?.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

describe('LabelEditor', () => {
  it('adds a typed label on Enter', () => {
    const { el, onChange } = editor(['design']);
    act(() => {
      addButton(el).click();
    });

    act(() => {
      type(field(el), 'infra');
    });
    act(() => {
      field(el).dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }),
      );
    });

    expect(onChange).toHaveBeenCalledWith(['design', 'infra']);
  });

  it('abandons on Escape, and does not bring the text back next time', () => {
    // The draft lives in this component's state, which OUTLIVES the field —
    // Escape unmounts the input but the string would survive it, so re-opening
    // would hand the user back the label they just backed out of.
    const { el, onChange } = editor([]);
    act(() => {
      addButton(el).click();
    });
    act(() => {
      type(field(el), 'oops');
    });

    act(() => {
      field(el).dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
      );
    });
    expect(onChange).not.toHaveBeenCalled();

    act(() => {
      addButton(el).click();
    });

    expect(field(el).value).toBe('');
  });

  it('abandons ONLY the label on Escape, never the dialog the field sits in', () => {
    // The field lives inside the New task dialog and the task popup, both of
    // which close on Escape. Backing out of one label must not take the whole
    // form down with it — and a draft task with it.
    const onClose = vi.fn();
    const onChange = vi.fn();
    ({ root, container } = openRoot());
    act(() => {
      root!.render(
        <Dialog open onClose={onClose} title="New task">
          <LabelEditor labels={[]} onChange={onChange} />
        </Dialog>,
      );
    });
    const el = document.body;
    act(() => {
      addButton(el).click();
    });
    act(() => {
      type(field(el), 'oops');
    });

    act(() => {
      field(el).dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'Escape',
          bubbles: true,
          cancelable: true,
        }),
      );
    });

    expect(onClose).not.toHaveBeenCalled();
    expect(field(el)).toBeNull();
    expect(onChange).not.toHaveBeenCalled();
  });

  it('ignores a duplicate instead of refusing it', () => {
    // The label is already on the task, so the user's intent is already met.
    const { el, onChange } = editor(['design']);
    act(() => {
      addButton(el).click();
    });
    act(() => {
      type(field(el), 'design');
    });
    act(() => {
      field(el).dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }),
      );
    });

    expect(onChange).not.toHaveBeenCalled();
  });

  it('removes the label its × belongs to', () => {
    const { el, onChange } = editor(['design', 'infra']);

    const remove = [...el.querySelectorAll('button')].find(
      (node) => node.getAttribute('aria-label') === 'Remove label infra',
    ) as HTMLButtonElement;
    act(() => {
      remove.click();
    });

    expect(onChange).toHaveBeenCalledWith(['design']);
  });

  it('adds only the suggestion Tabbed to, never the half-typed filter', () => {
    const { el, onChange } = editor([], ['ui polish']);
    act(() => {
      addButton(el).click();
    });
    act(() => {
      field(el).focus();
      type(field(el), 'pol');
    });
    const option = el.querySelector<HTMLButtonElement>(
      '[aria-label="Add label ui polish"]',
    )!;

    act(() => {
      option.focus();
    });
    act(() => {
      option.click();
    });

    expect(onChange.mock.calls).toEqual([[['ui polish']]]);
  });

  it('keeps the typed label when focus leaves the editor', () => {
    const { el, onChange } = editor([]);
    act(() => {
      addButton(el).click();
    });
    act(() => {
      field(el).focus();
      type(field(el), 'infra');
    });

    act(() => {
      field(el).blur();
    });

    expect(onChange).toHaveBeenCalledWith(['infra']);
  });

  describe('the labels this board already uses', () => {
    const suggestion = (el: HTMLElement, label: string): HTMLButtonElement =>
      el.querySelector<HTMLButtonElement>(
        `[aria-label="Add label ${label}"]`,
      ) as HTMLButtonElement;

    const suggestions = (el: HTMLElement): string[] =>
      [...el.querySelectorAll('button')]
        .map((node) => node.getAttribute('aria-label') ?? '')
        .filter((name) => name.startsWith('Add label '))
        .map((name) => name.slice('Add label '.length));

    it('adds one on a press, without retyping it', () => {
      const { el, onChange } = editor(['design'], ['bug']);
      act(() => {
        addButton(el).click();
      });

      act(() => {
        suggestion(el, 'bug').click();
      });

      expect(onChange).toHaveBeenCalledWith(['design', 'bug']);
    });

    it('narrows to what has been typed, case-insensitively', () => {
      const { el } = editor([], ['bug', 'Backend', 'ui']);
      act(() => {
        addButton(el).click();
      });

      act(() => {
        type(field(el), 'B');
      });

      expect(suggestions(el)).toEqual(['bug', 'Backend']);
    });
  });
});
