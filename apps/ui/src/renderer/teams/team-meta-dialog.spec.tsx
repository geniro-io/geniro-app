// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { TeamMeta } from './team-doc';
import { TeamMetaDialog } from './team-meta-dialog';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.clearAllMocks();
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.restoreAllMocks();
});

const onClose = vi.fn();
const onSubmit = vi.fn();

function render(
  props: {
    open?: boolean;
    busy?: boolean;
    error?: string | null;
    initial?: TeamMeta;
  } = {},
): void {
  act(() => {
    root.render(
      <TeamMetaDialog
        open={props.open ?? true}
        busy={props.busy ?? false}
        error={props.error ?? null}
        title="New team"
        submitLabel="Create"
        {...(props.initial ? { initial: props.initial } : {})}
        onClose={onClose}
        onSubmit={onSubmit}
      />,
    );
  });
}

function type(el: HTMLInputElement | HTMLTextAreaElement, value: string): void {
  act(() => {
    const proto =
      el instanceof HTMLTextAreaElement
        ? HTMLTextAreaElement.prototype
        : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

function nameInput(): HTMLInputElement {
  return document.querySelector<HTMLInputElement>('#team-name')!;
}

function descriptionInput(): HTMLTextAreaElement {
  return document.querySelector<HTMLTextAreaElement>('#team-description')!;
}

function submitButton(): HTMLButtonElement {
  return Array.from(document.querySelectorAll('button')).find((b) =>
    /Create/.test(b.textContent ?? ''),
  )!;
}

function submit(): void {
  act(() => {
    document
      .querySelector('form')!
      .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  });
}

describe('TeamMetaDialog', () => {
  it('submits the trimmed name and description', () => {
    render();
    type(nameInput(), '  Review team  ');
    type(descriptionInput(), '  Codes then reviews.  ');
    submit();

    expect(onSubmit).toHaveBeenCalledWith({
      name: 'Review team',
      description: 'Codes then reviews.',
    });
  });

  it('omits an empty description from the meta', () => {
    render();
    type(nameInput(), 'Solo');
    submit();

    expect(onSubmit).toHaveBeenCalledWith({ name: 'Solo' });
  });

  it('Cancel closes without submitting', () => {
    render();
    const cancel = Array.from(document.querySelectorAll('button')).find(
      (b) => b.textContent === 'Cancel',
    )!;
    act(() => {
      cancel.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(onClose).toHaveBeenCalled();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('blocks re-submitting while busy, with a spinner over its own label', () => {
    render({ busy: true });
    type(nameInput(), 'Review team');
    expect(
      submitButton().querySelector('[data-slot="spinner"]'),
    ).not.toBeNull();
    expect(submitButton().textContent).toBe('Create');
    expect(submitButton().getAttribute('aria-busy')).toBe('true');
    expect(submitButton().getAttribute('aria-disabled')).toBe('true');
    submit();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('shows a submit error inside the dialog', () => {
    render({ error: 'boom' });
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain(
      'boom',
    );
  });

  it('prefills the form from initial (the rename flow)', () => {
    render({ initial: { name: 'Demo team', description: 'Fans out work.' } });
    expect(nameInput().value).toBe('Demo team');
    expect(descriptionInput().value).toBe('Fans out work.');
    expect(submitButton().disabled).toBe(false);
  });

  it('keeps a typed field when the team changes under the open dialog, and refreshes the rest', () => {
    render({ initial: { name: 'Demo team', description: 'Fans out work.' } });
    type(nameInput(), 'My name');

    render({
      initial: { name: 'Renamed elsewhere', description: 'Reviews too.' },
    });

    expect(nameInput().value).toBe('My name');
    expect(descriptionInput().value).toBe('Reviews too.');
  });

  it('clears the previous draft when reopened without initial', () => {
    render();
    type(nameInput(), 'Old draft');
    render({ open: false });
    render({ open: true });
    expect(nameInput().value).toBe('');
  });
});
