// @vitest-environment jsdom
import { act, use } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it } from 'vitest';

import { SectionPage } from './section-page';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const unread = new Promise<never>(() => {});
const Unread = (): React.ReactNode => use(unread);

it('keeps the section’s tabs, and the pages beside it, while one page is still being read', () => {
  const container = document.createElement('div');
  const root = createRoot(container);
  act(() =>
    root.render(
      <>
        <SectionPage view="tasks">Board</SectionPage>
        <SectionPage view="teams">
          <Unread />
        </SectionPage>
      </>,
    ),
  );

  expect(
    container.querySelector('[data-section-tab="teams"]')?.ariaCurrent ??
      container
        .querySelector('[data-section-tab="teams"]')
        ?.getAttribute('aria-current'),
  ).toBe('page');
  expect(container.textContent).toContain('Board');
  act(() => root.unmount());
});
