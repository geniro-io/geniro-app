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
  el.querySelector<HTMLButtonElement>('[aria-label="Add a label"]')!;

const field = (): HTMLInputElement =>
  document.body.querySelector(
    'input[aria-label="Add labels…"]',
  ) as HTMLInputElement;

const options = (): HTMLButtonElement[] => [
  ...document.body.querySelectorAll<HTMLButtonElement>('[role="option"]'),
];

const option = (text: string): HTMLButtonElement =>
  options().find((node) => node.textContent === text)!;

function type(input: HTMLInputElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(
    HTMLInputElement.prototype,
    'value',
  )?.set;
  setter?.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

const press = (key: string): void => {
  act(() => {
    field().dispatchEvent(
      new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }),
    );
  });
};

describe('LabelEditor', () => {
  const open = (el: HTMLElement): void => {
    act(() => {
      addButton(el).click();
    });
  };

  it('makes a new label of what was typed, on Enter', () => {
    const { el, onChange } = editor(['design']);
    open(el);

    act(() => {
      type(field(), 'infra');
    });
    press('Enter');

    expect(onChange).toHaveBeenCalledWith(['design', 'infra']);
  });

  it('takes a label off when its row is pressed again', () => {
    const { el, onChange } = editor(
      ['design', 'infra'],
      ['design', 'infra', 'ui'],
    );
    open(el);

    act(() => {
      option('infra').click();
    });

    expect(onChange).toHaveBeenCalledWith(['design']);
  });

  it('empties the search on Escape, and closes neither the list nor the dialog it sits in', () => {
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
    open(document.body);
    act(() => {
      type(field(), 'oops');
    });

    press('Escape');

    expect(onClose).not.toHaveBeenCalled();
    expect(field().value).toBe('');
    expect(onChange).not.toHaveBeenCalled();
  });

  describe('the labels this board already uses', () => {
    it('adds one on a press, without retyping it', () => {
      const { el, onChange } = editor(['design'], ['bug']);
      open(el);

      act(() => {
        option('bug').click();
      });

      expect(onChange).toHaveBeenCalledWith(['design', 'bug']);
    });

    it('narrows to what has been typed, case-insensitively, and offers to make the rest', () => {
      const { el } = editor([], ['bug', 'Backend', 'ui']);
      open(el);

      act(() => {
        type(field(), 'B');
      });

      expect(options().map((node) => node.textContent)).toEqual([
        'bug',
        'Backend',
        'Create label “B”',
      ]);
    });

    it('moves with the arrows and takes the row it stands on', () => {
      const { el, onChange } = editor([], ['bug', 'docs']);
      open(el);

      press('ArrowDown');
      press('Enter');

      expect(onChange).toHaveBeenCalledWith(['docs']);
    });

    it('stays open after a pick, on the row it picked', () => {
      const { el } = editor([], ['bug', 'docs']);
      open(el);

      press('ArrowDown');
      press('Enter');

      expect(field().getAttribute('aria-activedescendant')).toBe(
        option('docs').id,
      );
    });
  });
});
