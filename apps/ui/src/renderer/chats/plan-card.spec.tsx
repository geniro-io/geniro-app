// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { openFold, pressFold, verdictOf } from '../__tests__/receipt';
import { CardLayoutProvider } from '../components/transcript-card';
import { ApprovalCard } from './approval-card';
import { PlanCard, PROPOSE_PLAN, readPlan } from './plan-card';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let container: HTMLDivElement | null = null;

function render(element: React.ReactElement): HTMLDivElement {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root!.render(element);
  });
  return container;
}

afterEach(() => {
  act(() => {
    root?.unmount();
  });
  container?.remove();
  root = null;
  container = null;
});

const buttonNamed = (el: HTMLElement, text: string): HTMLButtonElement =>
  [...el.querySelectorAll('button')].find((b) => b.textContent === text)!;

const click = (node: HTMLElement): void => {
  act(() => {
    node.click();
  });
};

/** Type into the controlled note box the way React's value tracker sees it. */
function typeInto(box: HTMLTextAreaElement, value: string): void {
  act(() => {
    const setter = Object.getOwnPropertyDescriptor(
      HTMLTextAreaElement.prototype,
      'value',
    )!.set!;
    setter.call(box, value);
    box.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

const PLAN = {
  title: 'Make the queue test deterministic',
  steps: [
    { title: 'Reproduce it', detail: 'Run the suite 20× with --seed' },
    { title: 'Replace the sleep with a wait-for' },
  ],
};

const card = (
  props: Partial<React.ComponentProps<typeof ApprovalCard>> = {},
): React.ReactElement => (
  <ApprovalCard
    toolName={PROPOSE_PLAN}
    input={PLAN}
    verdict={null}
    onRespond={() => {}}
    {...props}
  />
);

describe('readPlan', () => {
  it('reads a plan the daemon wrote', () => {
    expect(readPlan(PLAN)).toEqual({
      title: 'Make the queue test deterministic',
      steps: [
        { title: 'Reproduce it', detail: 'Run the suite 20× with --seed' },
        { title: 'Replace the sleep with a wait-for', detail: null },
      ],
    });
  });

  it('refuses every shape that is not one', () => {
    // The twin parser is defensive on purpose: a transcript replayed from an
    // older daemon must route to the permission body, never crash the row.
    for (const input of [
      null,
      'a plan',
      [],
      {},
      { title: 'no steps' },
      { title: 'bad steps', steps: 'one, two' },
      { title: 'nothing readable', steps: [{}, null, { detail: 'x' }] },
      { steps: [{ title: 'no title on the plan' }] },
    ]) {
      expect(readPlan(input)).toBeNull();
    }
  });
});

describe('PlanCard in the gallery layout', () => {
  it('draws Approve plan from the left of the footer bar and Decline last, pushed to its far end', () => {
    const el = render(
      <CardLayoutProvider value="gallery">
        <PlanCard
          plan={readPlan(PLAN)!}
          verdict={null}
          expired={false}
          onRespond={vi.fn()}
        />
      </CardLayoutProvider>,
    );
    const footer = el.querySelector<HTMLElement>(
      '[data-slot="transcript-card-footer"]',
    )!;
    expect(footer.dataset.layout).toBe('gallery');
    const buttons = [...footer.querySelectorAll('button')];
    expect(buttons.map((b) => b.textContent)).toEqual([
      'Approve plan',
      'Decline',
    ]);
    expect(buttons[1]!.className).toContain('ml-auto');
    expect(buttons[1]!.parentElement!.className).not.toContain(
      'justify-center',
    );
  });
});

describe('PlanCard in the manager chat', () => {
  it('keeps Decline pushed to the far end of its row', () => {
    const el = render(
      <PlanCard
        plan={readPlan(PLAN)!}
        verdict={null}
        expired={false}
        onRespond={vi.fn()}
      />,
    );
    expect(buttonNamed(el, 'Decline').className).toContain('ml-auto');
  });
});

describe('PlanCard', () => {
  it('draws the steps IN ORDER, numbered, with their details', () => {
    const el = render(card());
    const steps = [...el.querySelectorAll('li')];
    expect(steps).toHaveLength(2);
    expect(steps[0]?.querySelector('span')?.textContent).toBe('1');
    expect(steps[0]?.textContent).toContain('Reproduce it');
    expect(steps[0]?.textContent).toContain('Run the suite 20× with --seed');
    expect(steps[1]?.querySelector('span')?.textContent).toBe('2');
    expect(steps[1]?.textContent).toContain(
      'Replace the sleep with a wait-for',
    );
    // The plan's own title is the heading — not the tool name, which is what
    // the permission body would have shown.
    expect(el.textContent).toContain('Make the queue test deterministic');
    expect(el.textContent).not.toContain(PROPOSE_PLAN);
  });

  it('sends a bare verdict when nothing is typed', () => {
    // Arity matters at the far end: the daemon's note branch must not be
    // entered with an empty string, which it would then quote back at the user.
    const onRespond = vi.fn();
    const el = render(card({ onRespond }));
    click(buttonNamed(el, 'Approve plan'));
    expect(onRespond).toHaveBeenCalledWith(true);
  });

  it('sends the NOTE with either verdict, trimmed', () => {
    // The reason this card beats a prose plan: a rejection that says what to
    // do instead redirects the agent in the same press.
    for (const [label, allow] of [
      ['Approve plan', true],
      ['Decline', false],
    ] as const) {
      const onRespond = vi.fn();
      const el = render(card({ onRespond }));
      typeInto(el.querySelector('textarea')!, '  leave the parser alone  ');
      click(buttonNamed(el, label));
      expect(onRespond).toHaveBeenCalledWith(allow, 'leave the parser alone');
    }
  });

  it('FREEZES after one press, so a double-click cannot send twice', () => {
    const onRespond = vi.fn();
    const el = render(card({ onRespond }));
    click(buttonNamed(el, 'Approve plan'));
    expect(el.textContent).toContain('Sending…');
    expect(onRespond).toHaveBeenCalledTimes(1);
  });

  it('shows the verdict and the note back once settled', () => {
    const el = render(
      card({ verdict: false, answer: 'leave the parser alone' }),
    );
    openFold(el);
    expect(verdictOf(el).dataset.outcome).toBe('no');
    expect(verdictOf(el).textContent).toContain('You declined');
    expect(verdictOf(el).textContent).toContain('leave the parser alone');
    // The plan stays on screen: the rest of the conversation refers back to it.
    expect(el.textContent).toContain('Reproduce it');
    expect(el.querySelector('textarea')).toBeNull();
  });

  it('folds a settled plan to its summary; one press opens its steps on screen', () => {
    const el = render(card({ verdict: true }));
    expect(
      el.querySelector('[data-slot="settled-card-summary"]')?.textContent,
    ).toContain('You approved');
    expect(
      el.querySelector('[data-slot="settled-card-summary"]')?.textContent,
    ).toContain('Make the queue test deterministic');
    expect(el.textContent).not.toContain('Reproduce it');
    pressFold(el);
    expect(el.textContent).toContain('Reproduce it');
    expect(el.textContent).toContain('Replace the sleep with a wait-for');
    expect(el.querySelector('[data-slot="receipt"] button')).toBeNull();
    pressFold(el);
    expect(el.textContent).not.toContain('Reproduce it');
  });

  it('says so when the turn ended before an answer', () => {
    const el = render(card({ expired: true }));
    expect(el.textContent).toContain('expired');
    expect(el.querySelector('textarea')).toBeNull();
  });

  it('falls back to the PERMISSION body for an unreadable plan', () => {
    // A malformed call is still answerable — the same rule a question row
    // carrying no card obeys.
    const el = render(card({ input: { title: 'no steps here' } }));
    expect(buttonNamed(el, 'Deny')).toBeTruthy();
    expect(el.querySelector('ol')).toBeNull();
  });
});
