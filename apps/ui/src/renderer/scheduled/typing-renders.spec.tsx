// @vitest-environment jsdom
import { act } from 'react';
import type { Root } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';

import { mountRoots } from '../__tests__/mount-into-document';
import type * as targetSelectModule from '../chats/target-select';
import { ScheduleEditor } from './schedule-editor';
import { newDraft, type ScheduleDraft } from './schedule-model';

const renders = vi.hoisted(() => ({ targetSelect: 0 }));

vi.mock('../chats/target-select', async (importOriginal) => {
  const actual = await importOriginal<typeof targetSelectModule>();
  return {
    ...actual,
    TargetSelect: (props: Parameters<typeof actual.TargetSelect>[0]) => {
      renders.targetSelect += 1;
      return actual.TargetSelect(props);
    },
  };
});

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;

const openRoot = mountRoots();

function mount(onSave: (draft: ScheduleDraft) => Promise<void>): void {
  root = openRoot().root;
  act(() => {
    root!.render(
      <ScheduleEditor
        title="New schedule"
        initial={{
          ...newDraft('p1', new Date('2026-01-01T08:00:00')),
          name: 'Nightly',
          prompt: 'Run the check',
        }}
        projects={[{ id: 'p1', name: 'Typing lab' }]}
        teams={[]}
        agents={[]}
        cliDetections={null}
        settings={{ apis: null, recentConfigDirs: {}, configProfiles: [] }}
        onSave={onSave}
        onClose={vi.fn()}
      />,
    );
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

function submit(): void {
  const form = document.body.querySelector<HTMLFormElement>(
    'form[data-slot="schedule-editor"]',
  )!;
  act(() => {
    form.dispatchEvent(
      new Event('submit', { bubbles: true, cancelable: true }),
    );
  });
}

describe('schedule editor — typing redraws the field, not the form', () => {
  it('leaves the run-as picker alone while the name is typed, and saves the name', () => {
    const onSave = vi.fn((_draft: ScheduleDraft) => Promise.resolve());
    mount(onSave);
    const field =
      document.body.querySelector<HTMLInputElement>('#schedule-name')!;
    const before = renders.targetSelect;

    for (const text of ['N', 'Ni', 'Nig', 'Nigh', 'Night']) {
      typeText(field, text);
    }

    expect(field.value).toBe('Night');
    expect(renders.targetSelect).toBe(before);
    submit();
    expect(onSave).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'Night' }),
      expect.anything(),
    );
  });

  it('leaves the run-as picker alone while the prompt is typed, and saves the prompt', () => {
    const onSave = vi.fn((_draft: ScheduleDraft) => Promise.resolve());
    mount(onSave);
    const field =
      document.body.querySelector<HTMLTextAreaElement>('#schedule-prompt')!;
    const before = renders.targetSelect;

    for (const text of ['Run the checka', 'Run the checkab']) {
      typeText(field, text);
    }

    expect(renders.targetSelect).toBe(before);
    submit();
    expect(onSave).toHaveBeenCalledWith(
      expect.objectContaining({ prompt: 'Run the checkab' }),
      expect.anything(),
    );
  });
});
