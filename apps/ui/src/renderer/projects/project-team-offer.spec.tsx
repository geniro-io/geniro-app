// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ProjectTeamOffer } from './project-team-offer';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let container: HTMLDivElement | null = null;

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  root = null;
  container = null;
});

describe('ProjectTeamOffer', () => {
  it('opens the team list from the end of its picker, so a wide list stays over the page', () => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    act(() => {
      root!.render(
        <ProjectTeamOffer
          projectName="Shop website"
          teams={[
            {
              slug: 'plan-build-review-sample',
              name: 'Plan, build, review (sample)',
              memberCount: 3,
            },
          ]}
          onChoose={vi.fn()}
        />,
      );
    });

    act(() =>
      container!
        .querySelector<HTMLButtonElement>(
          'button[aria-label="Choose a team for Shop website"]',
        )!
        .click(),
    );

    const panel = document.querySelector('[role="listbox"]')!.parentElement!;
    expect(panel.className.split(' ')).toContain('right-0');
    expect(panel.className.split(' ')).not.toContain('left-0');
  });
});
