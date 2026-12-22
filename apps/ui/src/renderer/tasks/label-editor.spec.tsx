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
  alwaysAdding = false,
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
        alwaysAdding={alwaysAdding}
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

  it('stops offering more labels at the daemon’s own cap', () => {
    // Twenty is TASK_LABELS_MAX. Offering a 21st would earn a red banner from
    // the route rather than a validation message here.
    const { el } = editor(Array.from({ length: 20 }, (_, i) => `label-${i}`));

    expect(addButton(el)).toBeUndefined();
  });

  describe('as a menu opened to pick', () => {
    const offered = (el: HTMLElement): string[] =>
      [...el.querySelectorAll('[aria-label^="Add label "]')].map((node) =>
        node.getAttribute('aria-label')!.slice('Add label '.length),
      );

    it('has the field and the existing labels there at once, without + Label', () => {
      const { el } = editor(['design'], ['bug', 'design'], true);

      expect(field(el).placeholder).toBe('Add a label');
      expect(offered(el)).toEqual(['bug']);
      expect(addButton(el)).toBeUndefined();
    });

    it('keeps the field after a typed label is added', () => {
      const { el, onChange } = editor([], [], true);
      act(() => {
        type(field(el), 'infra');
      });

      act(() => {
        field(el).dispatchEvent(
          new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }),
        );
      });

      expect(onChange).toHaveBeenCalledWith(['infra']);
      expect(field(el).value).toBe('');
    });

    it.each([
      ['clears a typed draft and keeps the Escape', 'oops', true],
      ['leaves the Escape to the menu with nothing typed', '', false],
    ])('%s', (_case, typed, taken) => {
      const { el } = editor([], [], true);
      act(() => {
        type(field(el), typed);
      });
      const escape = new KeyboardEvent('keydown', {
        key: 'Escape',
        bubbles: true,
        cancelable: true,
      });

      act(() => {
        field(el).dispatchEvent(escape);
      });

      expect(escape.defaultPrevented).toBe(taken);
      expect(field(el).value).toBe('');
    });

    it('offers nothing past the daemon’s cap', () => {
      const { el } = editor(
        Array.from({ length: 20 }, (_, i) => `label-${i}`),
        ['bug'],
        true,
      );

      expect(field(el)).toBeNull();
      expect(offered(el)).toEqual([]);
    });

    it('takes no focus of its own: the menu it opens in decides that', () => {
      const { el } = editor([], ['bug'], true);

      expect(document.activeElement).not.toBe(field(el));
    });

    it('moves no focus into the field on a press', () => {
      const { el } = editor([], ['bug'], true);

      act(() => {
        el.querySelector<HTMLButtonElement>(
          '[aria-label="Add label bug"]',
        )!.click();
      });

      expect(document.activeElement).not.toBe(field(el));
    });
  });

  describe.each([
    ['in the Labels menu', true],
    ['behind + Label', false],
  ])('the keyboard %s', (_mode, alwaysAdding) => {
    const typed = (): ReturnType<typeof editor> & {
      option: () => HTMLButtonElement;
      outside: () => void;
    } => {
      const drawn = editor([], ['bug', 'ui polish'], alwaysAdding);
      if (!alwaysAdding) {
        act(() => {
          addButton(drawn.el).click();
        });
      }
      act(() => {
        field(drawn.el).focus();
        type(field(drawn.el), 'pol');
      });
      const elsewhere = document.body.appendChild(
        document.createElement('button'),
      );
      return {
        ...drawn,
        option: () =>
          drawn.el.querySelector<HTMLButtonElement>(
            '[aria-label="Add label ui polish"]',
          )!,
        outside: () => {
          act(() => {
            elsewhere.focus();
          });
          elsewhere.remove();
        },
      };
    };
    const tabToOption = (option: HTMLButtonElement): void => {
      act(() => {
        option.focus();
      });
    };

    it('adds nothing as Tab reaches a suggestion, and keeps the filter', () => {
      const { el, onChange, option } = typed();

      tabToOption(option());

      expect(onChange).not.toHaveBeenCalled();
      expect(field(el).value).toBe('pol');
    });

    it('adds only the suggestion pressed there, and returns to the field', () => {
      const { el, onChange, option } = typed();
      tabToOption(option());

      act(() => {
        option().click();
      });

      expect(onChange.mock.calls).toEqual([[['ui polish']]]);
      expect(document.activeElement).toBe(field(el));
    });

    it('clears the filter on Escape from a suggestion, and keeps the Escape', () => {
      const { el, onChange, option } = typed();
      tabToOption(option());
      const escape = new KeyboardEvent('keydown', {
        key: 'Escape',
        bubbles: true,
        cancelable: true,
      });

      act(() => {
        option().dispatchEvent(escape);
      });

      expect(escape.defaultPrevented).toBe(true);
      expect(onChange).not.toHaveBeenCalled();
      if (!alwaysAdding) {
        act(() => {
          addButton(el).click();
        });
      }
      expect(field(el).value).toBe('');
    });

    it('adds the text when focus leaves the editor from the field', () => {
      const { onChange, outside } = typed();

      outside();

      expect(onChange.mock.calls).toEqual([[['pol']]]);
    });

    it('adds nothing when focus leaves the editor from a suggestion', () => {
      const { onChange, option, outside } = typed();
      tabToOption(option());

      outside();

      expect(onChange).not.toHaveBeenCalled();
    });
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

    it('offers them only once the user has reached for + Label', () => {
      // A permanent row of them would be noise on every card; the moment
      // somebody wants one is the moment they pressed the button.
      const { el } = editor([], ['bug', 'ui']);
      expect(suggestions(el)).toEqual([]);

      act(() => {
        addButton(el).click();
      });

      expect(suggestions(el)).toEqual(['bug', 'ui']);
    });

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

    it('holds focus so the press is not eaten by the field’s own blur', () => {
      // `onBlur` commits and closes the editor, which unmounts the chip before
      // its click can land — so without the prevented mousedown the control
      // does nothing at all.
      const { el } = editor([], ['bug']);
      act(() => {
        addButton(el).click();
      });

      const event = new MouseEvent('mousedown', {
        bubbles: true,
        cancelable: true,
      });
      act(() => {
        suggestion(el, 'bug').dispatchEvent(event);
      });

      expect(event.defaultPrevented).toBe(true);
    });

    it('never offers a label the card already carries', () => {
      const { el } = editor(['bug'], ['bug', 'ui']);
      act(() => {
        addButton(el).click();
      });

      expect(suggestions(el)).toEqual(['ui']);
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

    it('caps the row and SAYS how many it is withholding', () => {
      // A label that exists but is off screen must not read as one that does
      // not exist — the sentence is what points at typing as the way past it.
      const { el } = editor(
        [],
        Array.from({ length: 12 }, (_unused, i) => `label-${i}`),
      );
      act(() => {
        addButton(el).click();
      });

      expect(suggestions(el)).toHaveLength(8);
      expect(el.textContent).toContain('+4 more');
    });

    it('stays open after a press, so several can be added in a row', () => {
      const { el } = editor([], ['bug', 'ui']);
      act(() => {
        addButton(el).click();
      });

      act(() => {
        suggestion(el, 'bug').click();
      });

      expect(field(el)).not.toBeNull();
    });
  });
});
