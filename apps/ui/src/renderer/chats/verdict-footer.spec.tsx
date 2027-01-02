// @vitest-environment jsdom
import { act } from 'react';
import type { Root } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';

import { mountRoots } from '../__tests__/mount-into-document';
import {
  type CardLayout,
  CardLayoutProvider,
} from '../components/transcript-card';
import { useHazardGate } from './text-hazard-gate';
import {
  ApprovedElsewhereContext,
  CardVerdict,
  VerdictFooter,
} from './verdict-footer';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let container: HTMLDivElement | null = null;

const openRoot = mountRoots();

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
  ({ root, container } = openRoot());
  act(() => {
    root!.render(
      <CardLayoutProvider value={layout}>
        <Footer onRespond={vi.fn()} />
      </CardLayoutProvider>,
    );
  });
  return container;
}

it('takes no yes where the card is approved in another window, and still takes a no', () => {
  const onRespond = vi.fn();
  ({ root, container } = openRoot());
  act(() => {
    root!.render(
      <ApprovedElsewhereContext value="Waits for Geniro on a Mac">
        <Footer onRespond={onRespond} />
      </ApprovedElsewhereContext>,
    );
  });
  const buttons = [...container.querySelectorAll('button')];
  expect(buttons.map(({ textContent }) => textContent)).not.toContain('Allow');
  expect(container.textContent).toContain('Waits for Geniro on a Mac');
  act(() => buttons.at(-1)!.click());
  expect(onRespond).toHaveBeenCalledWith(false);
});

describe('VerdictFooter in the gallery layout', () => {
  it('draws Allow first, the offered option after it and the refusal last', () => {
    const el = draw('gallery');
    const footer = el.querySelector<HTMLElement>(
      '[data-slot="transcript-card-footer"]',
    )!;
    expect(footer.dataset.layout).toBe('gallery');
    const buttons = [...footer.querySelectorAll('button')];
    expect(buttons.map((b) => b.textContent)).toEqual([
      'Allow',
      'Allow for this run',
      'Don’t allow',
    ]);
  });
});

describe('CardVerdict', () => {
  const AT = '2026-10-18T14:32:00Z';

  const clockOf = (iso: string): string => {
    const local = new Date(iso);
    return `${String(local.getHours()).padStart(2, '0')}:${String(local.getMinutes()).padStart(2, '0')}`;
  };

  const drawVerdict = (node: React.ReactElement): HTMLElement => {
    ({ root, container } = openRoot());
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

  it('draws no button of its own when it has none to draw', () => {
    const verdict = drawVerdict(
      <CardVerdict outcome={true} verb="You approved" detail="Saved" />,
    );
    expect(verdict.querySelector('button')).toBeNull();
  });
});
