// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  LESSON_CORRECTION,
  LESSON_REFINES,
  REFLECTION_FOOTER,
} from '../__fixtures__/lessons';
import { formatUsd } from '../chats/agent-activity';
import { formatDuration } from '../stats/stats-format';
import { type LessonOutcomeView, LessonsCard } from './lessons-card';
import type * as buttonModule from './ui/button';

const renders = vi.hoisted(() => ({ button: 0 }));

vi.mock('./ui/button', async (importOriginal) => {
  const actual = await importOriginal<typeof buttonModule>();
  return {
    ...actual,
    Button: (props: Parameters<typeof actual.Button>[0]) => {
      renders.button += 1;
      return actual.Button(props);
    },
  };
});

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const LOOK = { formatDuration, formatUsd };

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

async function render(
  props: Parameters<typeof LessonsCard>[0] extends infer P
    ? Partial<P> & { lessons: P extends { lessons: infer L } ? L : never }
    : never,
): Promise<HTMLDivElement> {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root!.render(
      <LessonsCard
        look={LOOK}
        outcomes={{}}
        reflection={REFLECTION_FOOTER}
        {...props}
      />,
    );
  });
  return container;
}

function buttonNamed(el: HTMLElement, name: string): HTMLButtonElement {
  const found = [...el.querySelectorAll('button')].find(
    (button) => button.textContent?.trim() === name,
  );
  if (!found) {
    throw new Error(`no button named ${name}`);
  }
  return found;
}

async function press(target: HTMLElement): Promise<void> {
  await act(async () => {
    target.click();
  });
}

function typeInto(
  field: HTMLInputElement | HTMLTextAreaElement,
  value: string,
): void {
  const setter = Object.getOwnPropertyDescriptor(
    Object.getPrototypeOf(field) as object,
    'value',
  )!.set!;
  act(() => {
    setter.call(field, value);
    field.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

function savedOutcome(proposalId: string): LessonOutcomeView {
  return {
    proposalId,
    status: 'saved',
    by: 'user',
    title: LESSON_CORRECTION.title,
    rule: LESSON_CORRECTION.rule,
    target: { kind: 'memory', scope: 'project', type: 'feedback' },
    memoryHandle: 'm21',
    resultRef: null,
    reason: null,
  };
}

describe('LessonsCard — typing redraws the field, not the lesson', () => {
  it('leaves the lesson’s buttons alone while a saved lesson’s title is typed, and saves the text', async () => {
    const onEdit = vi.fn(async () => undefined);
    const el = await render({
      lessons: [LESSON_CORRECTION],
      outcomes: { [LESSON_CORRECTION.id]: savedOutcome(LESSON_CORRECTION.id) },
      onEdit,
    });
    await press(buttonNamed(el, 'Edit'));
    const before = renders.button;

    typeInto(
      el.querySelector<HTMLInputElement>('input[aria-label="Lesson title"]')!,
      'Run tests through pnpm',
    );

    expect(renders.button).toBe(before);
    await press(buttonNamed(el, 'Save'));
    expect(onEdit).toHaveBeenCalledWith(LESSON_CORRECTION.id, {
      title: 'Run tests through pnpm',
      rule: LESSON_CORRECTION.rule,
    });
  });

  it('leaves the lesson’s buttons alone while a proposed lesson’s reason is typed, and sends it', async () => {
    const onReject = vi.fn(async () => undefined);
    const el = await render({ lessons: [LESSON_REFINES], onReject });
    await press(buttonNamed(el, 'Reject'));
    const before = renders.button;

    typeInto(
      el.querySelector<HTMLInputElement>('input[aria-label="Reject reason"]')!,
      'Not a rule',
    );

    expect(renders.button).toBe(before);
    await press(buttonNamed(el, 'Reject'));
    expect(onReject).toHaveBeenCalledWith(LESSON_REFINES.id, 'Not a rule');
  });
});
