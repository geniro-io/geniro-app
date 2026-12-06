// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, type Mock, vi } from 'vitest';

import { MEMORY_PROJECTS, MEMORY_TEAMS } from '../__fixtures__/memories';
import type * as fieldModule from './field';
import { createLiveValue, type LiveValue } from './live-value';
import {
  MEMORY_BODY_MAX_BYTES,
  MEMORY_TITLE_MAX_CHARS,
  MemoryForm,
  type MemoryFormValue,
  projectIdOfScope,
  scopeSelectValue,
  teamSlugOfScope,
} from './memory-form';

const renders = vi.hoisted(() => ({ field: 0 }));

vi.mock('./field', async (importOriginal) => {
  const actual = await importOriginal<typeof fieldModule>();
  return {
    ...actual,
    Field: (props: Parameters<typeof actual.Field>[0]) => {
      renders.field += 1;
      return actual.Field(props);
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

const VALID: MemoryFormValue = {
  title: 'A sent invoice is never edited',
  body: 'Issue a credit note.',
  type: 'feedback',
  projectId: null,
  teamSlug: null,
};

interface Spies {
  onSubmit: Mock<() => void>;
  onCancel: Mock<() => void>;
  store: LiveValue<MemoryFormValue>;
}

function render(
  initial: MemoryFormValue,
  props: {
    saving?: boolean;
    error?: string | null;
    locked?: boolean;
  } = {},
): { el: HTMLDivElement; spies: Spies } {
  const spies: Spies = {
    onSubmit: vi.fn<() => void>(),
    onCancel: vi.fn<() => void>(),
    store: createLiveValue(initial),
  };
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root!.render(
      <MemoryForm
        value={spies.store}
        projects={MEMORY_PROJECTS}
        teams={MEMORY_TEAMS}
        scopeLocked={props.locked ?? false}
        saving={props.saving ?? false}
        error={props.error ?? null}
        submitLabel="Save note"
        onSubmit={spies.onSubmit}
        onCancel={spies.onCancel}
      />,
    );
  });
  return { el: container, spies };
}

function type(
  field: HTMLInputElement | HTMLTextAreaElement,
  text: string,
): void {
  const proto =
    field instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : HTMLInputElement.prototype;
  act(() => {
    Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(field, text);
    field.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

const titleField = (el: HTMLElement): HTMLInputElement =>
  el.querySelector<HTMLInputElement>('[data-slot="input"]')!;
const bodyField = (el: HTMLElement): HTMLTextAreaElement =>
  el.querySelector<HTMLTextAreaElement>('[data-slot="textarea"]')!;
const submit = (el: HTMLElement): HTMLButtonElement =>
  [...el.querySelectorAll('button')].find(
    (button) => button.textContent === 'Save note',
  )!;
const cancel = (el: HTMLElement): HTMLButtonElement =>
  [...el.querySelectorAll('button')].find(
    (button) => button.textContent === 'Cancel',
  )!;

function press(target: HTMLElement, key: string): void {
  act(() => {
    target.dispatchEvent(
      new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }),
    );
  });
}

function pick(el: HTMLElement, trigger: number, label: string): void {
  act(() => {
    el.querySelectorAll<HTMLElement>('[data-menu-trigger]')[trigger]!.click();
  });
  const option = [...el.querySelectorAll<HTMLElement>('[role="option"]')].find(
    (candidate) => candidate.textContent?.includes(label),
  );
  act(() => {
    option!.click();
  });
}

describe('scope encoding', () => {
  it('round-trips global, a project and a team through the select value', () => {
    expect(scopeSelectValue(null)).toBe('');
    expect(scopeSelectValue('p1')).toBe('p1');
    expect(scopeSelectValue(null, 'alpha')).toBe('team:alpha');
    expect(projectIdOfScope('team:alpha')).toBeNull();
    expect(teamSlugOfScope('team:alpha')).toBe('alpha');
    expect(teamSlugOfScope('p1')).toBeNull();
    expect(projectIdOfScope('p1')).toBe('p1');
    expect(teamSlugOfScope('')).toBeNull();
  });
});

describe('MemoryForm', () => {
  it('calls onSubmit from the button once title and note are filled in', () => {
    const { el, spies } = render(VALID);
    expect(submit(el).disabled).toBe(false);
    act(() => submit(el).click());
    expect(spies.onSubmit).toHaveBeenCalledTimes(1);
  });

  it('disables submit while saving', () => {
    const { el } = render(VALID, { saving: true });
    expect(submit(el).disabled).toBe(true);
  });

  it('disables submit for a blank title or a blank note', () => {
    expect(submit(render({ ...VALID, title: '   ' }).el).disabled).toBe(true);
    act(() => root!.unmount());
    container!.remove();
    expect(submit(render({ ...VALID, body: '\n ' }).el).disabled).toBe(true);
  });

  it('disables submit past the title limit and accepts exactly the limit', () => {
    const limit = 'a'.repeat(MEMORY_TITLE_MAX_CHARS);
    const { el } = render({ ...VALID, title: limit });
    expect(submit(el).disabled).toBe(false);
    type(titleField(el), `${limit}a`);
    expect(submit(el).disabled).toBe(true);
  });

  it('counts the note in UTF-8 bytes and disables submit past the byte limit', () => {
    const { el } = render({ ...VALID, body: 'é' });
    expect(
      el.querySelector('[data-slot="memory-body-bytes"]')!.textContent,
    ).toBe(`2 / ${MEMORY_BODY_MAX_BYTES} bytes`);
    type(bodyField(el), 'é'.repeat(MEMORY_BODY_MAX_BYTES / 2));
    expect(submit(el).disabled).toBe(false);
    type(bodyField(el), `${'é'.repeat(MEMORY_BODY_MAX_BYTES / 2)}a`);
    expect(submit(el).disabled).toBe(true);
    expect(
      el.querySelector('[data-slot="memory-body-bytes"]')!.textContent,
    ).toBe(`${MEMORY_BODY_MAX_BYTES + 1} / ${MEMORY_BODY_MAX_BYTES} bytes`);
  });

  it('submits on Enter in the title, but not while submit is disabled', () => {
    const filled = render(VALID);
    press(titleField(filled.el), 'Enter');
    expect(filled.spies.onSubmit).toHaveBeenCalledTimes(1);
    act(() => root!.unmount());
    container!.remove();
    const blank = render({ ...VALID, title: '' });
    press(titleField(blank.el), 'Enter');
    expect(blank.spies.onSubmit).not.toHaveBeenCalled();
  });

  it('cancels on Escape and on the Cancel button', () => {
    const { el, spies } = render(VALID);
    press(titleField(el), 'Escape');
    expect(spies.onCancel).toHaveBeenCalledTimes(1);
    act(() => cancel(el).click());
    expect(spies.onCancel).toHaveBeenCalledTimes(2);
  });

  it('keeps the typed title and note in its store', () => {
    const { el, spies } = render(VALID);
    type(titleField(el), 'New title');
    type(bodyField(el), 'New note');
    expect(spies.store.get()).toMatchObject({
      title: 'New title',
      body: 'New note',
    });
  });

  it('leaves the other fields alone while the title and note are typed', () => {
    const { el } = render(VALID);
    const before = renders.field;
    type(titleField(el), 'New title');
    type(bodyField(el), 'New note');
    expect(renders.field).toBe(before);
  });

  it('offers the four memory types, each with a line saying what it holds, and reports the chosen one', () => {
    const { el, spies } = render(VALID);
    const group = el.querySelector<HTMLElement>('[role="group"]')!;
    const options = [...group.querySelectorAll<HTMLButtonElement>('button')];
    expect(options.map((option) => option.getAttribute('aria-label'))).toEqual([
      'Project',
      'Reference',
      'Feedback',
      'About you',
    ]);
    expect(
      [...group.querySelectorAll('[data-slot="option-detail"]')].map(
        (detail) => detail.textContent,
      ),
    ).toEqual([
      'A fact about the work: a convention, a decision and its reason, a command that works.',
      'Where to look: a document, a page or a system that holds the answer.',
      'A correction or preference you gave: what the agents should or should not do.',
      'Something about you: your role, what you know, how you like to work.',
    ]);
    expect(
      options.map((option) => option.getAttribute('aria-pressed')),
    ).toEqual(['false', 'false', 'true', 'false']);
    act(() => options[0]!.click());
    expect(spies.store.get().type).toBe('project');
  });

  it('maps Global to a null project and a project to its id', () => {
    const { el, spies } = render({ ...VALID, projectId: 'project-billing' });
    pick(el, 0, 'Global');
    expect(spies.store.get().projectId).toBeNull();
    pick(el, 0, 'Website');
    expect(spies.store.get().projectId).toBe('project-website');
  });

  it('files a note under a team and clears the project, and back', () => {
    const { el, spies } = render({ ...VALID, projectId: 'project-billing' });
    pick(el, 0, 'Review crew');
    expect(spies.store.get()).toMatchObject({
      projectId: null,
      teamSlug: 'review-crew',
    });
    pick(el, 0, 'Website');
    expect(spies.store.get()).toMatchObject({
      projectId: 'project-website',
      teamSlug: null,
    });
    pick(el, 0, 'Release train');
    pick(el, 0, 'Global');
    expect(spies.store.get()).toMatchObject({
      projectId: null,
      teamSlug: null,
    });
  });

  it('keeps a team the library no longer lists selectable under its slug', () => {
    const { el } = render({ ...VALID, teamSlug: 'gone-team' });
    act(() => {
      el.querySelectorAll<HTMLElement>('[data-menu-trigger]')[0]!.click();
    });
    expect(
      [...el.querySelectorAll('[role="option"]')].map((o) => o.textContent),
    ).toContain('gone-team');
  });

  it('says a locked team scope in words, with no picker to change it', () => {
    const { el } = render(
      { ...VALID, teamSlug: 'review-crew' },
      { locked: true },
    );
    expect(el.querySelector('[data-menu-trigger]')).toBeNull();
    expect(
      el.querySelector('[data-slot="memory-scope-fixed"]')!.textContent,
    ).toBe('This team — only Review crew’s runs read it.');
  });

  it('explains what the scope picker decides behind its "?"', () => {
    const { el } = render(VALID);
    expect(el.querySelector('[aria-label="About Scope"]')).not.toBeNull();
  });

  it('shows the error it is given', () => {
    const { el } = render(VALID, { error: 'Title already taken' });
    expect(el.querySelector('[role="alert"]')!.textContent).toBe(
      'Title already taken',
    );
  });
});
