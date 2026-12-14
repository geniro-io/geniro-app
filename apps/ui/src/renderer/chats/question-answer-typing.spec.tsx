// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type * as buttonModule from '../components/ui/button';
import { ApprovalCard } from './approval-card';

const renders = vi.hoisted(() => ({ buttons: 0 }));

vi.mock('../components/ui/button', async (importOriginal) => {
  const actual = await importOriginal<typeof buttonModule>();
  return {
    ...actual,
    Button: (props: Parameters<typeof actual.Button>[0]) => {
      renders.buttons += 1;
      return actual.Button(props);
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

function mount(node: React.ReactElement): HTMLDivElement {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root!.render(node);
  });
  return container;
}

function typeInto(field: HTMLTextAreaElement, value: string): void {
  act(() => {
    Object.getOwnPropertyDescriptor(
      HTMLTextAreaElement.prototype,
      'value',
    )!.set!.call(field, value);
    field.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

const QUESTION = {
  questions: [
    {
      question: 'Which color should the header be?',
      header: 'Color',
      options: [{ label: 'Red' }, { label: 'Blue' }],
      multiSelect: false,
    },
  ],
};

const answerField = (el: HTMLElement): HTMLTextAreaElement =>
  el.querySelector<HTMLTextAreaElement>(
    'textarea[aria-label="Answer the agent\'s question"]',
  )!;

const buttonNamed = (el: HTMLElement, label: string): HTMLButtonElement =>
  [...el.querySelectorAll<HTMLButtonElement>('button')].find(
    (button) => button.textContent?.trim() === label,
  )!;

describe('typing an answer redraws the field, not the question card around it', () => {
  it('leaves the card buttons alone while the answer is typed, and sends the typed answer', () => {
    const onRespond = vi.fn();
    const el = mount(
      <ApprovalCard
        toolName="AskUserQuestion"
        input={QUESTION}
        questions={QUESTION.questions}
        verdict={null}
        onRespond={onRespond}
      />,
    );
    const field = answerField(el);
    typeInto(field, 'a');
    const before = renders.buttons;

    typeInto(field, 'ab');
    typeInto(field, 'abc');
    typeInto(field, 'abcd');

    expect(renders.buttons).toBe(before);
    act(() => {
      buttonNamed(el, 'Send answer').click();
    });
    expect(onRespond.mock.calls.at(-1)?.[1]).toBe('abcd');
  });

  it('sends the answer typed last when Enter is pressed, not the one drawn before the keystroke', () => {
    const onRespond = vi.fn();
    const el = mount(
      <ApprovalCard
        toolName="AskUserQuestion"
        input={QUESTION}
        questions={QUESTION.questions}
        verdict={null}
        onRespond={onRespond}
      />,
    );
    const field = answerField(el);
    typeInto(field, 'b');
    typeInto(field, 'bl');
    typeInto(field, 'blu');
    typeInto(field, 'blue');

    act(() => {
      field.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }),
      );
    });
    expect(onRespond.mock.calls.at(-1)?.[1]).toBe('blue');
  });
});
