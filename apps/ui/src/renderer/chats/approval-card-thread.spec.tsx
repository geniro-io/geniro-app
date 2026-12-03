// @vitest-environment jsdom
import { act } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { mountIntoDocument } from '../__tests__/mount-into-document';
import {
  answerButtonsOf,
  openFold,
  pressFold,
  verdictOf,
} from '../__tests__/receipt';
import { ApprovalCard } from './approval-card';
import { formatClockTime } from './relative-time';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const render = mountIntoDocument();

const SEND = {
  thread: 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11',
  message: `First line\n${'x'.repeat(1_200)}\nthe closing words`,
  wake: true,
};

describe('a message to another thread, as an approval card', () => {
  it('draws the whole message under the title of the thread it would reach', () => {
    const el = render(
      <ApprovalCard
        toolName="message_thread"
        input={SEND}
        threadTitle="Pelican"
        threadText={SEND.message}
        verdict={null}
        requestId="req-1"
        onRespond={() => {}}
      />,
    );
    expect(el.textContent).toContain(
      'Agent wants to send a message to Pelican',
    );
    expect(el.textContent).toContain('the closing words');
  });

  it('is approved or denied in one press, with no acknowledgment for its line breaks and no option to remember it', () => {
    const onRespond = vi.fn();
    const el = render(
      <ApprovalCard
        toolName="message_thread"
        input={SEND}
        threadTitle="Pelican"
        threadText={SEND.message}
        verdict={null}
        requestId="req-1"
        onRespond={onRespond}
      />,
    );
    const buttons = [...el.querySelectorAll<HTMLButtonElement>('button')];
    expect(buttons.map((button) => button.textContent)).toEqual([
      'Approve',
      'Deny',
    ]);
    act(() => buttons[1]!.click());
    expect(onRespond.mock.calls[0]?.[0]).toBe(false);
  });

  it('shows the settled answer and offers no buttons once answered', () => {
    const el = render(
      <ApprovalCard
        toolName="message_thread"
        input={SEND}
        threadTitle="Pelican"
        threadText={SEND.message}
        verdict={true}
        requestId="req-1"
        onRespond={() => {}}
      />,
    );
    expect(answerButtonsOf(el)).toHaveLength(0);
    openFold(el);
    expect(verdictOf(el).dataset.outcome).toBe('yes');
    expect(verdictOf(el).textContent).toContain('You approved');
    expect(el.querySelector('[data-slot="receipt"] button')).toBeNull();
  });

  it('folds a settled message to its summary; one press opens its text and a verdict carrying the answer’s time', () => {
    const answeredAt = '2026-11-30T15:31:00';
    const el = render(
      <ApprovalCard
        toolName="message_thread"
        input={SEND}
        threadTitle="Pelican"
        threadText={SEND.message}
        verdict={true}
        verdictTime={answeredAt}
        requestId="req-1"
        onRespond={() => {}}
      />,
    );
    expect(
      el.querySelector('[data-slot="settled-card-summary"]')?.textContent,
    ).toContain('You approved');
    expect(el.querySelector('[data-slot="card-verdict"]')).toBeNull();
    pressFold(el);
    expect(el.textContent).toContain(SEND.message);
    expect(el.querySelector('[data-slot="receipt"] button')).toBeNull();
    expect(verdictOf(el).textContent).toContain(formatClockTime(answeredAt));
    pressFold(el);
    expect(el.querySelector('[data-slot="card-verdict"]')).toBeNull();
  });

  it('holds Approve until a direction override in the title is acknowledged', () => {
    const el = render(
      <ApprovalCard
        toolName="message_thread"
        input={SEND}
        threadTitle={'Peli‮can'}
        threadText={SEND.message}
        verdict={null}
        requestId="req-1"
        onRespond={() => {}}
      />,
    );
    const approve = (): HTMLButtonElement =>
      [...el.querySelectorAll<HTMLButtonElement>('button')].find(
        (button) => button.textContent === 'Approve',
      )!;
    expect(el.querySelector('[data-slot="hazard-warning"]')).not.toBeNull();
    expect(approve().disabled).toBe(true);
    act(() => el.querySelector<HTMLButtonElement>('[role="switch"]')!.click());
    expect(approve().disabled).toBe(false);
  });

  it('draws the ordinary permission card when a title comes with no text', () => {
    const el = render(
      <ApprovalCard
        toolName="message_thread"
        input={SEND}
        threadTitle="Pelican"
        verdict={null}
        requestId="req-1"
        onRespond={() => {}}
      />,
    );
    expect(el.textContent).toContain('Agent wants to run a tool');
  });

  it('draws the ordinary permission card when no thread title is given', () => {
    const el = render(
      <ApprovalCard
        toolName="message_thread"
        input={SEND}
        verdict={null}
        requestId="req-1"
        onRespond={() => {}}
      />,
    );
    expect(el.textContent).toContain('Agent wants to run a tool');
    expect(el.textContent).not.toContain('Agent asks to send a message');
  });
});
