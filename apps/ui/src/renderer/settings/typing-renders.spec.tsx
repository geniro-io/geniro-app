// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type * as settingsGroupModule from '../components/settings-group';
import { type FastActionDraft, FastActionsPane } from './fast-actions';

const renders = vi.hoisted(() => ({ group: 0 }));

vi.mock('../components/settings-group', async (importOriginal) => {
  const actual = await importOriginal<typeof settingsGroupModule>();
  return {
    ...actual,
    SettingsGroup: (props: Parameters<typeof actual.SettingsGroup>[0]) => {
      renders.group += 1;
      return actual.SettingsGroup(props);
    },
  };
});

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

function mount(
  onSave: (draft: FastActionDraft, id: string | null) => void,
): void {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root!.render(
      <FastActionsPane actions={[]} onSave={onSave} onDelete={vi.fn()} />,
    );
  });
}

function pressButton(text: string): void {
  const button = [
    ...document.body.querySelectorAll<HTMLButtonElement>('button'),
  ].find((candidate) => candidate.textContent?.trim() === text)!;
  act(() => {
    button.click();
  });
}

function typeText(
  field: HTMLInputElement | HTMLTextAreaElement,
  text: string,
): void {
  const prototype =
    field instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(prototype, 'value')!.set!;
  act(() => {
    setter.call(field, text);
    field.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

describe('fast actions — typing redraws the field, not the list', () => {
  it('leaves the list alone while the name is typed, and saves the name', () => {
    const onSave = vi.fn(
      (_draft: FastActionDraft, _id: string | null) => undefined,
    );
    mount(onSave);
    pressButton('New action');
    const field = document.body.querySelector<HTMLInputElement>(
      'input[aria-label="Fast action name"]',
    )!;
    const before = renders.group;

    for (const text of ['R', 'Re', 'Rev']) {
      typeText(field, text);
    }

    expect(field.value).toBe('Rev');
    expect(renders.group).toBe(before);
    const description = document.body.querySelector<HTMLTextAreaElement>(
      'textarea[aria-label="What it says"], textarea',
    )!;
    typeText(description, 'Check it');
    pressButton('Add action');
    expect(onSave).toHaveBeenCalledWith(
      { name: 'Rev', description: 'Check it' },
      null,
    );
  });

  it('caps the description where it is typed, and saves the capped text', () => {
    const onSave = vi.fn(
      (_draft: FastActionDraft, _id: string | null) => undefined,
    );
    mount(onSave);
    pressButton('New action');
    const name = document.body.querySelector<HTMLInputElement>(
      'input[aria-label="Fast action name"]',
    )!;
    typeText(name, 'Long');
    const description =
      document.body.querySelector<HTMLTextAreaElement>('textarea')!;
    typeText(description, 'x'.repeat(6000));
    expect(description.value.length).toBeLessThanOrEqual(5000);
    pressButton('Add action');
    expect(onSave.mock.calls[0]?.[0].description.length).toBeLessThanOrEqual(
      5000,
    );
  });
});
