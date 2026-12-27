// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';

import { mountIntoDocument } from '../__tests__/mount-into-document';
import { PageBanner, PageBannerSlotContext } from './page-banner';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const render = mountIntoDocument();

function slot(): HTMLElement {
  return document.body.appendChild(document.createElement('div'));
}

describe('PageBanner', () => {
  it('draws nothing while there is nothing to say', () => {
    const over = slot();
    const page = render(
      <PageBannerSlotContext.Provider value={over}>
        <PageBanner>
          {null}
          {false}
        </PageBanner>
      </PageBannerSlotContext.Provider>,
    );

    expect(page.childElementCount).toBe(0);
    expect(over.childElementCount).toBe(0);
    over.remove();
  });

  it('lays what it says over the page’s top edge, so nothing on the page moves', () => {
    const over = slot();
    const page = render(
      <PageBannerSlotContext.Provider value={over}>
        <PageBanner>
          <p>Couldn’t load the notes.</p>
        </PageBanner>
        <p>The notes</p>
      </PageBannerSlotContext.Provider>,
    );

    expect(page.textContent).toBe('The notes');
    expect(over.textContent).toBe('Couldn’t load the notes.');
    over.remove();
  });

  it('says it in place where no page is around', () => {
    const page = render(
      <PageBanner>
        <p>Couldn’t load the notes.</p>
      </PageBanner>,
    );

    expect(page.textContent).toBe('Couldn’t load the notes.');
  });
});
