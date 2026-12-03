// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  type CardLayout,
  CardLayoutProvider,
} from '../components/transcript-card';
import { useHazardGate } from './text-hazard-gate';
import { CardVerdict, VerdictFooter } from './verdict-footer';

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

function Footer({
  onRespond,
}: {
  onRespond: (allow: boolean) => void;
}): React.JSX.Element {
  const gate = useHazardGate('ls -la');
  return (
    <VerdictFooter
      verdict={null}
      expired={false}
      sending={false}
      gate={gate}
      respond={onRespond}
      optionButtons={<button type="button">Allow for this run</button>}
      verdictLine={null}
    />
  );
}

function draw(layout: CardLayout): HTMLElement {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root!.render(
      <CardLayoutProvider value={layout}>
        <Footer onRespond={vi.fn()} />
      </CardLayoutProvider>,
    );
  });
  return container;
}

describe('VerdictFooter in the gallery layout', () => {
  it('draws Approve and the option from the left of the footer bar, and Deny last, pushed to its far end', () => {
    const el = draw('gallery');
    const footer = el.querySelector<HTMLElement>(
      '[data-slot="transcript-card-footer"]',
    )!;
    expect(footer.dataset.layout).toBe('gallery');
    const buttons = [...footer.querySelectorAll('button')];
    expect(buttons.map((b) => b.textContent)).toEqual([
      'Approve',
      'Allow for this run',
      'Deny',
    ]);
    expect(buttons[2]!.className).toContain('ml-auto');
    expect(buttons[2]!.parentElement!.className).not.toContain(
      'justify-center',
    );
  });
});

describe('VerdictFooter in the manager chat', () => {
  it('keeps Deny pushed to the far end of its row', () => {
    const el = draw('chat');
    const deny = [...el.querySelectorAll('button')].find(
      (b) => b.textContent === 'Deny',
    )!;
    expect(deny.className).toContain('ml-auto');
    expect(deny.parentElement!.className).not.toContain('justify-center');
  });
});

describe('CardVerdict', () => {
  const AT = '2026-10-18T14:32:00Z';

  const clockOf = (iso: string): string => {
    const local = new Date(iso);
    return `${String(local.getHours()).padStart(2, '0')}:${String(local.getMinutes()).padStart(2, '0')}`;
  };

  const drawVerdict = (node: React.ReactElement): HTMLElement => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    act(() => {
      root!.render(node);
    });
    return container.querySelector<HTMLElement>('[data-slot="card-verdict"]')!;
  };

  it('draws who answered and what came of it, the detail whole in its title, the time formatted', () => {
    const verdict = drawVerdict(
      <CardVerdict
        outcome={true}
        verb="You approved"
        detail="Saved as “review-pair”"
        time={AT}
      />,
    );
    expect(verdict.textContent).toContain('You approved');
    expect(verdict.textContent).toContain('Saved as “review-pair”');
    expect(
      verdict.querySelector('[title="Saved as “review-pair”"]'),
    ).not.toBeNull();
    expect(verdict.textContent).toContain(clockOf(AT));
    expect(verdict.textContent).not.toContain(AT);
  });

  it('takes the full width of its footer, so a long detail gives way inside the card', () => {
    const verdict = drawVerdict(
      <CardVerdict
        outcome={false}
        verb="You approved"
        detail="Not saved — the team file changed on disk"
      />,
    );
    expect(verdict.className).toContain('w-full');
    expect(verdict.className).toContain('min-w-0');
  });

  it('is a success line for an allowed verdict', () => {
    const allowed = drawVerdict(
      <CardVerdict outcome={true} verb="You approved" />,
    );
    expect(allowed.dataset.outcome).toBe('yes');
    expect(
      allowed.querySelector('[data-slot="receipt-glyph"]')!.className,
    ).toContain('text-success');
  });

  it('is marked no, and drawn destructive, for a declined verdict or one not saved', () => {
    const declined = drawVerdict(
      <CardVerdict outcome={false} verb="You declined" />,
    );
    expect(declined.dataset.outcome).toBe('no');
    expect(
      declined.querySelector('[data-slot="receipt-glyph"]')!.className,
    ).toContain('text-destructive');
  });

  it('echoes the note the user sent, in the verdict', () => {
    const verdict = drawVerdict(
      <CardVerdict
        outcome={false}
        verb="You declined"
        note="leave the parser alone"
      />,
    );
    expect(verdict.textContent).toContain('leave the parser alone');
  });

  it('draws its children below the line', () => {
    const verdict = drawVerdict(
      <CardVerdict outcome={true} verb="You approved">
        <p>Applied by this window.</p>
      </CardVerdict>,
    );
    expect(verdict.textContent).toContain('Applied by this window.');
  });

  it('draws no button of its own when it has none to draw', () => {
    const verdict = drawVerdict(
      <CardVerdict outcome={true} verb="You approved" detail="Saved" />,
    );
    expect(verdict.querySelector('button')).toBeNull();
  });
});
