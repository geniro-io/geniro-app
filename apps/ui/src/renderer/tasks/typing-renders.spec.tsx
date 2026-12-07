// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type * as taskFieldsModule from './task-fields';
import type * as propertyChipsModule from './task-property-chips';

const renders = vi.hoisted(() => ({ basicRows: 0, chips: 0 }));

vi.mock('./task-fields', async (importOriginal) => {
  const actual = await importOriginal<typeof taskFieldsModule>();
  return {
    ...actual,
    TaskBasicRows: (props: Parameters<typeof actual.TaskBasicRows>[0]) => {
      renders.basicRows += 1;
      return actual.TaskBasicRows(props);
    },
  };
});

vi.mock('./task-property-chips', async (importOriginal) => {
  const actual = await importOriginal<typeof propertyChipsModule>();
  return {
    ...actual,
    TaskPropertyChips: (
      props: Parameters<typeof actual.TaskPropertyChips>[0],
    ) => {
      renders.chips += 1;
      return actual.TaskPropertyChips(props);
    },
  };
});

import { aTask } from './__tests__/fixtures';
import { NewTaskDialog } from './new-task-dialog';
import { TaskDetail } from './task-detail';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let container: HTMLDivElement | null = null;

afterEach(() => {
  act(() => {
    root?.unmount();
  });
  container?.remove();
  root = null;
  container = null;
});

function mount(node: React.ReactNode): void {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root!.render(node);
  });
}

function typeInto(
  field: HTMLInputElement | HTMLTextAreaElement,
  text: string,
): void {
  const prototype =
    field instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(prototype, 'value')!.set!;
  for (const end of [1, 2, 3, 4].map((n) => text.slice(0, n))) {
    act(() => {
      setter.call(field, field.value + end.slice(-1));
      field.dispatchEvent(new Event('input', { bubbles: true }));
    });
  }
}

describe('typing redraws the field, not the card around it', () => {
  it('leaves the property rows of the task panel alone while the description is typed, and saves the text on Save', () => {
    const onSave = vi.fn();
    mount(
      <TaskDetail
        task={aTask({ title: 'Wire the board', description: 'Old text' })}
        onClose={vi.fn()}
        onSave={onSave}
      />,
    );
    act(() => {
      document.body
        .querySelector<HTMLButtonElement>(
          'button[aria-label="Edit description"]',
        )!
        .click();
    });
    const field =
      document.body.querySelector<HTMLTextAreaElement>('#task-description')!;
    const before = renders.basicRows;

    typeInto(field, 'abcd');

    expect(renders.basicRows).toBe(before);
    act(() => {
      [...document.body.querySelectorAll('button')]
        .find((button) => button.textContent?.trim() === 'Save')!
        .click();
    });
    expect(onSave).toHaveBeenCalledWith({ description: 'Old textabcd' });
  });

  it('leaves the property rows of the task panel alone while the title is typed, and saves it on blur', () => {
    const onSave = vi.fn();
    mount(
      <TaskDetail
        task={aTask({ title: 'Wire the board' })}
        onClose={vi.fn()}
        onSave={onSave}
      />,
    );
    act(() => {
      document.body
        .querySelector<HTMLButtonElement>('button[aria-label="Edit title"]')!
        .click();
    });
    const field = document.body.querySelector<HTMLInputElement>(
      'input[aria-label="Task title"]',
    )!;
    const before = renders.basicRows;

    typeInto(field, 'abcd');

    expect(renders.basicRows).toBe(before);
    act(() => {
      field.blur();
    });
    expect(onSave).toHaveBeenCalledWith({ title: 'Wire the boardabcd' });
  });

  it('leaves the chips of the New task dialog alone while the description is typed', () => {
    mount(
      <NewTaskDialog
        open
        onClose={vi.fn()}
        onCreate={vi.fn()}
        context={{
          project: { target: 'claude', runConfig: null, folder: '/repo' },
          teams: [],
          cliDetections: null,
          agentsApi: null,
          capabilitiesApi: null,
        }}
      />,
    );
    const field = document.body.querySelector<HTMLTextAreaElement>(
      '#new-task-description',
    )!;
    const before = renders.chips;

    typeInto(field, 'abcd');

    expect(renders.chips).toBe(before);
  });
});
