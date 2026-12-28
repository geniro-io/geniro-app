// @vitest-environment jsdom
import { act } from 'react';
import type { Root } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';

import type * as taskFieldsModule from './task-fields';

const renders = vi.hoisted(() => ({ workerRows: 0 }));

vi.mock('./task-fields', async (importOriginal) => {
  const actual = await importOriginal<typeof taskFieldsModule>();
  return {
    ...actual,
    TaskWorkerRows: (props: Parameters<typeof actual.TaskWorkerRows>[0]) => {
      renders.workerRows += 1;
      return actual.TaskWorkerRows(props);
    },
  };
});

import { mountRoots } from '../__tests__/mount-into-document';
import { aTask } from './__tests__/fixtures';
import { TaskDetail } from './task-detail';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;

const openRoot = mountRoots();

function mount(node: React.ReactNode): void {
  root = openRoot().root;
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
    const before = renders.workerRows;
    expect(before).toBeGreaterThan(0);

    typeInto(field, 'abcd');

    expect(renders.workerRows).toBe(before);
    act(() => {
      [...document.body.querySelectorAll('button')]
        .find((button) => button.textContent?.trim() === 'Save')!
        .click();
    });
    expect(onSave).toHaveBeenCalledWith({
      description: 'Old textabcd',
      expectedDescription: 'Old text',
    });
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
    const before = renders.workerRows;
    expect(before).toBeGreaterThan(0);

    typeInto(field, 'abcd');

    expect(renders.workerRows).toBe(before);
    act(() => {
      field.blur();
    });
    expect(onSave).toHaveBeenCalledWith({ title: 'Wire the boardabcd' });
  });
});
