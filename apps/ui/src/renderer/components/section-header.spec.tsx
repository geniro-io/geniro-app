// @vitest-environment jsdom
import { act } from 'react';
import { describe, expect, it } from 'vitest';

import { mountRoots } from '../__tests__/mount-into-document';
import type { AppView } from './nav-rail';
import { SectionHeader } from './section-header';
import { SectionNavContext } from './section-nav';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const openRoot = mountRoots();

describe('SectionHeader in a desktop window', () => {
  it('leads to every page of its section, with no main menu to go through', () => {
    const visited: AppView[] = [];
    const { root, container } = openRoot();
    act(() =>
      root.render(
        <SectionNavContext.Provider
          value={{
            onNavigate: (view) => visited.push(view),
            counts: {},
            details: {},
          }}>
          <SectionHeader view="agents" />
        </SectionNavContext.Provider>,
      ),
    );

    const tabs = [
      ...container.querySelectorAll<HTMLButtonElement>('[data-section-tab]'),
    ];
    expect(tabs.map((tab) => tab.dataset.sectionTab)).toEqual([
      'agents',
      'teams',
      'knowledge',
      'mcp',
    ]);
    act(() => tabs[1]!.click());
    expect(visited).toEqual(['teams']);
  });
});
