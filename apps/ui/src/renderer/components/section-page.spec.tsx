// @vitest-environment jsdom
import { act, use } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it } from 'vitest';

import { SectionHeader } from './section-header';
import { SectionPage } from './section-page';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const unread = new Promise<never>(() => {});
const Unread = (): React.ReactNode => use(unread);

it('keeps the page’s name, and the pages beside it, while one page is still being read', () => {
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

  expect(container.querySelector('header')?.textContent).toContain('Agents');
  expect(
    container.querySelector('[data-section-tab][aria-current="page"]')
      ?.textContent,
  ).toBe('Teams');
  expect(container.textContent).toContain('Board');
  act(() => root.unmount());
});

async function openUnreadPage(): Promise<{
  arrive: () => Promise<void>;
  tab: () => HTMLButtonElement;
  elsewhere: HTMLButtonElement;
  close: () => void;
}> {
  let read!: () => void;
  const reading = new Promise<void>((resolve) => {
    read = resolve;
  });
  const Page = (): React.ReactNode => {
    use(reading);
    return <SectionHeader view="teams" />;
  };
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  await act(async () =>
    root.render(
      <>
        <button type="button">Elsewhere</button>
        <SectionPage view="teams">
          <Page />
        </SectionPage>
      </>,
    ),
  );
  return {
    arrive: async () => {
      await act(async () => read());
      await new Promise((resolve) => {
        requestAnimationFrame(resolve);
      });
    },
    tab: () => container.querySelector('[data-section-tab="teams"]')!,
    elsewhere: container.querySelector('button')!,
    close: () => {
      act(() => root.unmount());
      container.remove();
    },
  };
}

it('keeps the keyboard on the current tab when a page still being read comes up', async () => {
  const page = await openUnreadPage();
  const waiting = page.tab();
  waiting.focus();

  await page.arrive();

  expect(page.tab()).not.toBe(waiting);
  expect(document.activeElement).toBe(page.tab());
  page.close();
});

it('leaves the keyboard where the user moved it before the page came up', async () => {
  const page = await openUnreadPage();
  page.tab().focus();
  page.elsewhere.focus();

  await page.arrive();

  expect(document.activeElement).toBe(page.elsewhere);
  page.close();
});
