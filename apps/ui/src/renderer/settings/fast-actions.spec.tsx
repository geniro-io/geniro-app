// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { FastAction } from '../../shared/contracts';
import { MAX_FAST_ACTION_NAME, MAX_FAST_ACTIONS } from '../../shared/contracts';
import { FastActionsPane } from './fast-actions';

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
  vi.restoreAllMocks();
});

function action(over: Partial<FastAction> = {}): FastAction {
  return {
    id: 'fa-1',
    name: 'Review the branch',
    description: 'Review what changed on this branch and report findings.',
    ...over,
  };
}

function render(
  props: Partial<React.ComponentProps<typeof FastActionsPane>> = {},
): {
  onSave: ReturnType<typeof vi.fn>;
  onDelete: ReturnType<typeof vi.fn>;
} {
  const onSave = vi.fn();
  const onDelete = vi.fn();
  act(() => {
    root.render(
      <FastActionsPane
        actions={[action()]}
        onSave={onSave}
        onDelete={onDelete}
        {...props}
      />,
    );
  });
  return { onSave, onDelete };
}

/** The one button whose accessible name matches, or a failure naming what was found. */
function button(name: string, within: Element = container): HTMLButtonElement {
  const found = [...within.querySelectorAll('button')].find(
    (b) =>
      b.getAttribute('aria-label') === name || b.textContent?.trim() === name,
  );
  if (!found) {
    throw new Error(
      `no button "${name}" — found: ${[...within.querySelectorAll('button')]
        .map((b) => b.getAttribute('aria-label') ?? b.textContent?.trim())
        .join(' | ')}`,
    );
  }
  return found;
}

const dialog = (): HTMLElement | null =>
  document.body.querySelector<HTMLElement>('[role="dialog"]');

function click(el: HTMLElement): void {
  act(() => {
    el.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  });
}

function field(label: string): HTMLInputElement | HTMLTextAreaElement {
  const found = container.querySelector<HTMLInputElement | HTMLTextAreaElement>(
    `[aria-label="${label}"]`,
  );
  if (!found) {
    throw new Error(`no field "${label}"`);
  }
  return found;
}

/** Type into a controlled field the way React's own onChange sees it. */
function type(el: HTMLInputElement | HTMLTextAreaElement, value: string): void {
  act(() => {
    const setter = Object.getOwnPropertyDescriptor(
      el instanceof HTMLTextAreaElement
        ? HTMLTextAreaElement.prototype
        : HTMLInputElement.prototype,
      'value',
    )?.set;
    setter?.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

const nameField = (): HTMLInputElement =>
  field('Prompt name') as HTMLInputElement;
const descriptionField = (): HTMLTextAreaElement =>
  container.querySelector('textarea') as HTMLTextAreaElement;

describe('FastActionsPane — where a prompt is found', () => {
  it('names the + of the message field over the list and on the empty page, never a button under the field', () => {
    render();
    expect(container.querySelector('h2')!.textContent).toBe(
      'Under + in the message field',
    );

    render({ actions: [] });
    expect(container.textContent).toContain(
      'You find it under + in the message field of a chat.',
    );
    expect(container.textContent).not.toMatch(/button/i);
  });

  it('says a deleted prompt goes from that menu', () => {
    render();
    act(() => button('Edit the prompt “Review the branch”').click());
    act(() => button('Delete').click());

    expect(document.querySelector('[role="dialog"]')!.textContent).toContain(
      'It goes from the + menu of the message field too.',
    );
  });
});

describe('FastActionsPane — list', () => {
  it('pressing a row opens THAT action in the editor', () => {
    // The row's press is an edit, not a press of the action: this screen is
    // where actions are written, and the buttons that USE one live under the
    // composer (`chats/fast-action-bar.tsx`).
    render({
      actions: [
        action({ id: 'a', name: 'First' }),
        action({
          id: 'b',
          name: 'Second',
          description: 'Do the second thing.',
        }),
      ],
    });
    click(button('Edit the prompt “Second”'));
    expect(nameField().value).toBe('Second');
    expect(descriptionField().value).toBe('Do the second thing.');
  });

  it('cancelling the delete question keeps the prompt and its editor', () => {
    const { onDelete } = render();
    click(button('Edit the prompt “Review the branch”'));
    click(button('Delete'));
    click(button('Cancel', dialog()!));

    expect(onDelete).not.toHaveBeenCalled();
    expect(dialog()).toBeNull();
    expect(nameField().value).toBe('Review the branch');
  });

  it('deleting asks first, and only the confirm deletes', async () => {
    const { onDelete } = render();
    click(button('Edit the prompt “Review the branch”'));
    click(button('Delete'));
    expect(onDelete).not.toHaveBeenCalled();
    expect(dialog()?.textContent).toContain('Delete this prompt?');
    await act(async () => {
      button('Delete', dialog()!).dispatchEvent(
        new MouseEvent('click', { bubbles: true }),
      );
    });
    expect(onDelete).toHaveBeenCalledWith('fa-1');
    expect(dialog()).toBeNull();
    expect(container.querySelector('textarea')).toBeNull();
  });

  it('offers no delete in the editor of a prompt not yet saved', () => {
    render({ actions: [] });
    click(button('New prompt'));
    expect(container.textContent).not.toContain('Delete');
  });
});

describe('FastActionsPane — editor', () => {
  const openNew = (): void => click(button('New prompt'));

  it('saves a new action against a null id, trimmed', () => {
    const { onSave } = render({ actions: [] });
    openNew();
    type(nameField(), '  Standup  ');
    type(descriptionField(), '  What changed since yesterday?  ');
    click(button('Add'));
    expect(onSave).toHaveBeenCalledWith(
      { name: 'Standup', description: 'What changed since yesterday?' },
      null,
    );
  });

  it('saves an edit back against the SAME id', () => {
    const { onSave } = render({ actions: [action({ id: 'fa-9' })] });
    click(button('Edit the prompt “Review the branch”'));
    type(nameField(), 'Review it harder');
    click(button('Save'));
    expect(onSave).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'Review it harder' }),
      'fa-9',
    );
  });

  it('asks once more before replacing an action another device changed under the edit', () => {
    const onSave =
      vi.fn<React.ComponentProps<typeof FastActionsPane>['onSave']>();
    render({ onSave });
    click(button('Edit the prompt “Review the branch”'));
    type(descriptionField(), 'Mine.');
    render({ actions: [action({ description: 'Theirs.' })], onSave });

    click(button('Save'));
    expect(onSave).not.toHaveBeenCalled();
    expect(descriptionField().value).toBe('Mine.');
    expect(container.textContent).toContain('Not saved: it was changed');

    click(button('Save'));
    expect(onSave).toHaveBeenCalledExactlyOnceWith(
      { name: 'Review the branch', description: 'Mine.' },
      'fa-1',
    );
  });

  it.each([
    ['changed', [action({ description: 'Theirs.' })]],
    ['deleted', []],
  ])(
    'says a save was refused for an action %s elsewhere beside the buttons, in height the form always holds',
    (what, stored) => {
      render();
      click(button('Edit the prompt “Review the branch”'));
      type(descriptionField(), 'Mine.');
      const footer = button('Save').parentElement!;
      const form = footer.parentElement!;
      const before = [...form.children];
      const height = footer.className;
      render({ actions: stored });

      click(button('Save'));

      expect([...form.children]).toEqual(before);
      expect(form.querySelector('[role="alert"]')?.textContent).toContain(
        `Not saved: it was ${what}`,
      );
      expect(footer.contains(form.querySelector('[role="alert"]'))).toBe(true);
      expect(footer.className).toBe(height);
      expect(footer.className).toContain('min-h-[32px]');
    },
  );

  it('refuses a nameless action and keeps the editor open', () => {
    const { onSave } = render({ actions: [] });
    openNew();
    type(descriptionField(), 'Something useful.');
    click(button('Add'));
    expect(onSave).not.toHaveBeenCalled();
    expect(container.textContent).toContain('Give the prompt a name');
    // Still the editor — closing would discard what was typed.
    expect(nameField()).toBeTruthy();
  });

  it('refuses an action that would write NOTHING', () => {
    // A press writes the description into the message box, so an action with
    // none is a button that does nothing at all — and the IPC schema refuses
    // the empty string anyway, which would throw away the whole settings patch.
    const { onSave } = render({ actions: [] });
    openNew();
    type(nameField(), 'Empty');
    type(descriptionField(), '   ');
    click(button('Add'));
    expect(onSave).not.toHaveBeenCalled();
    expect(container.textContent).toContain('Write what the prompt says.');
  });

  it('refuses a name longer than the IPC schema accepts, rather than losing the save', () => {
    // That boundary throws on the WHOLE patch, so without this guard the editor
    // closes, the row shows from React state, and nothing is written.
    const { onSave } = render({ actions: [] });
    openNew();
    const long = 'x'.repeat(MAX_FAST_ACTION_NAME + 1);
    // Past the field's own maxLength, so it is set directly — a paste through
    // a harness that does not enforce it lands here.
    type(nameField(), long);
    type(descriptionField(), 'Fine.');
    click(button('Add'));
    expect(onSave).not.toHaveBeenCalled();
    expect(container.textContent).toContain(String(long.length));
  });

  it('refuses a new action once the list is full, and still allows editing one', () => {
    const full = Array.from({ length: MAX_FAST_ACTIONS }, (_, i) =>
      action({ id: `fa-${i}`, name: `Action ${i}` }),
    );
    const { onSave } = render({ actions: full });
    click(button('New prompt'));
    type(nameField(), 'One too many');
    type(descriptionField(), 'Nope.');
    click(button('Add'));
    expect(onSave).not.toHaveBeenCalled();
    expect(container.textContent).toContain(`${MAX_FAST_ACTIONS} prompts`);

    click(button('Cancel'));
    click(button('Edit the prompt “Action 0”'));
    type(nameField(), 'Renamed');
    click(button('Save'));
    // An edit ADDS nothing, so the cap has nothing to say about it.
    expect(onSave).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'Renamed' }),
      'fa-0',
    );
  });
});

describe('FastActionsPane — explanations and long lists', () => {
  const many = (count: number): FastAction[] =>
    Array.from({ length: count }, (_, index) => ({
      id: `fa-${index}`,
      name: `Action ${index}`,
      description: `Do thing ${index}.`,
    }));
  const rows = (): number =>
    container.querySelectorAll('[data-slot="settings-list"] li').length;

  it('shows eight actions and opens the rest on a press', () => {
    render({ actions: many(10) });
    expect(rows()).toBe(8);

    const toggle = container.querySelector<HTMLButtonElement>(
      '[data-slot="show-all"]',
    )!;
    expect(toggle.textContent).toBe('Show all 10 prompts');
    click(toggle);
    expect(rows()).toBe(10);
  });

  it('counts the prompts against the most it holds only from forty', () => {
    render({ actions: many(39) });
    expect(container.textContent).not.toContain(`of ${MAX_FAST_ACTIONS}`);
    render({ actions: many(40) });
    expect(container.textContent).toContain(`40 of ${MAX_FAST_ACTIONS}`);
  });
});
