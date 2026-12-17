// @vitest-environment jsdom
import { act } from 'react';
import type { Root } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';

import { mountRoots } from '../__tests__/mount-into-document';
import { ProjectTeamOffer } from './project-team-offer';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let container: HTMLDivElement | null = null;

const openRoot = mountRoots();

describe('ProjectTeamOffer', () => {
  it('opens the team list from the end of its picker, so a wide list stays over the page', () => {
    ({ root, container } = openRoot());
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
