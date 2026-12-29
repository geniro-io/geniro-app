// @vitest-environment jsdom
import { act, type ComponentProps } from 'react';
import type { Root } from 'react-dom/client';
import { describe, expect, it, type Mock, onTestFinished, vi } from 'vitest';

import {
  MEMORY_PROJECTS,
  MEMORY_TEAMS,
  memoryEntry,
} from '../__fixtures__/memories';
import { mountRoots } from '../__tests__/mount-into-document';
import type * as fieldModule from './field';
import { createLiveValue, type LiveValue } from './live-value';
import {
  MEMORY_BODY_MAX_BYTES,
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

const openRoot = mountRoots();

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
    projects?: ComponentProps<typeof MemoryForm>['projects'];
  } = {},
): { el: HTMLDivElement; spies: Spies } {
  const spies: Spies = {
    onSubmit: vi.fn<() => void>(),
    onCancel: vi.fn<() => void>(),
    store: createLiveValue(initial),
  };
  ({ root, container } = openRoot());
  act(() => {
    root!.render(
      <MemoryForm
        value={spies.store}
        projects={
          props.projects === undefined ? MEMORY_PROJECTS : props.projects
        }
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

function answerSave(
  spies: Spies,
  props: Partial<ComponentProps<typeof MemoryForm>>,
): void {
  act(() => {
    root!.render(
      <MemoryForm
        value={spies.store}
        projects={MEMORY_PROJECTS}
        teams={MEMORY_TEAMS}
        saving={false}
        error={null}
        submitLabel="Save note"
        onSubmit={spies.onSubmit}
        onCancel={spies.onCancel}
        {...props}
      />,
    );
  });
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

  it('takes a title of 160 characters and not of 161', () => {
    expect(
      submit(render({ ...VALID, title: 'a'.repeat(160) }).el).disabled,
    ).toBe(false);
    expect(
      submit(render({ ...VALID, title: 'a'.repeat(161) }).el).disabled,
    ).toBe(true);
  });

  it('counts a title in characters after trimming, not in UTF-16 units', () => {
    const title = `${'a'.repeat(143)}${'🧪'.repeat(10)}`; // 153 characters, 163 units
    const { el } = render({ ...VALID, title });
    type(bodyField(el), 'Only the note was edited.');
    expect(submit(el).disabled).toBe(false);
    type(titleField(el), `  ${'a'.repeat(159)}🧪  `);
    expect(submit(el).disabled).toBe(false);
    type(titleField(el), `${'a'.repeat(160)}🧪`);
    expect(submit(el).disabled).toBe(true);
    expect(el.textContent).toContain('161 / 160 characters');
    expect(titleField(el).getAttribute('maxlength')).toBeNull();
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

  it.each([
    ['an entry changed elsewhere', { changed: memoryEntry({ rev: 2 }) }],
    ['a refusal', { error: 'Similar entries exist: m33.' }],
  ])('keeps its buttons on screen when %s is added above them', (_, answer) => {
    const { el, spies } = render(VALID);
    const buttons = el.querySelector<HTMLElement>('[data-keyboard-actions]')!;
    const reveal = vi.fn();
    buttons.scrollIntoView = reveal;
    answerSave(spies, {});
    expect(reveal).not.toHaveBeenCalled();

    answerSave(spies, answer);
    expect(reveal).toHaveBeenCalledExactlyOnceWith({ block: 'nearest' });
  });

  it('says a refusal in a place it always keeps, so Save stays under the pointer', () => {
    const { el, spies } = render(VALID);
    const form = el.querySelector<HTMLElement>('[data-slot="memory-form"]')!;
    const slot = form.querySelector<HTMLElement>('[data-slot="error-slot"]')!;
    const fields = [...form.children];
    expect(slot.classList).toContain('h-[32px]');

    answerSave(spies, { error: 'Similar entries exist: m33.' });

    expect(slot.textContent).toBe('Similar entries exist: m33.');
    expect([...form.children]).toEqual(fields);
  });

  it('scrolls the page by the height of a conflict it adds, so Save stays under the pointer', () => {
    const { el, spies } = render(VALID);
    el.style.overflowY = 'auto';
    Object.defineProperty(el, 'scrollHeight', { value: 900 });
    Object.defineProperty(el, 'clientHeight', { value: 400 });
    el.scrollTop = 100;
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(
      function (this: Element) {
        const top = this.matches('[data-slot="memory-form-changed"]')
          ? 300
          : 480;
        return new DOMRect(0, top, 300, 28);
      },
    );
    onTestFinished(() => {
      vi.restoreAllMocks();
    });

    answerSave(spies, { changed: memoryEntry({ rev: 2 }) });

    expect(el.scrollTop).toBe(280);
  });

  it('shows the whole name of every project and team in the scope menu', () => {
    const { el } = render(VALID);
    act(() => {
      el.querySelectorAll<HTMLElement>('[data-menu-trigger]')[0]!.click();
    });
    const labels = [...el.querySelectorAll('[data-slot="menu-item-label"]')];
    for (const { name } of [...MEMORY_PROJECTS, ...MEMORY_TEAMS]) {
      const label = labels.find((candidate) => candidate.textContent === name)!;
      expect(label.classList).not.toContain('truncate');
    }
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

  it('maps Every chat to a null project and a project to its id', () => {
    const { el, spies } = render({ ...VALID, projectId: 'project-billing' });
    pick(el, 0, 'Every chat');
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
    pick(el, 0, 'Every chat');
    expect(spies.store.get()).toMatchObject({
      projectId: null,
      teamSlug: null,
    });
  });

  it('names a deleted project in the scope of an entry left under it, and files the entry elsewhere', () => {
    const { el, spies } = render({ ...VALID, projectId: 'gone-project' });
    const scope = el.querySelector<HTMLElement>('[id$="-scope"]')!;
    expect(scope.textContent).toContain('A removed project');
    pick(el, 0, 'Every chat');
    expect(spies.store.get().projectId).toBeNull();
    expect(scope.textContent).toBe('Every chat');
  });

  it('never calls a project removed before the projects are read', () => {
    const { el } = render(
      { ...VALID, projectId: 'project-billing' },
      { projects: null },
    );
    expect(el.textContent).not.toContain('A removed project');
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
});
