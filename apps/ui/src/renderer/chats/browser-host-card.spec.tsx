// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  foldToggleOf,
  pressFold,
  settledLineOf,
  verdictOf,
} from '../__tests__/receipt';
import { CardLayoutProvider } from '../components/transcript-card';
import { ApprovalCard } from './approval-card';
import {
  BrowserHostCard,
  type BrowserHostRequest,
  readBrowserHostRequest,
} from './browser-host-card';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const REQUEST: BrowserHostRequest = {
  host: 'staging.acme.dev',
  url: 'https://staging.acme.dev/login',
  memberName: 'QA',
};

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const button = (label: string): HTMLButtonElement | undefined =>
  [...container.querySelectorAll('button')].find(
    (candidate) => candidate.textContent === label,
  );

function press(label: string): void {
  act(() => button(label)!.click());
}

describe('the new-host card in the gallery layout', () => {
  it('draws Allow and the remembering option, and the refusal last', () => {
    act(() =>
      root.render(
        <CardLayoutProvider value="gallery">
          <BrowserHostCard
            request={REQUEST}
            verdict={null}
            onRespond={vi.fn()}
          />
        </CardLayoutProvider>,
      ),
    );
    const footer = container.querySelector<HTMLElement>(
      '[data-slot="transcript-card-footer"]',
    )!;
    expect(footer.dataset.layout).toBe('gallery');
    const buttons = [...footer.querySelectorAll('button')];
    expect(buttons.map((b) => b.textContent)).toEqual([
      'Allow',
      'Allow in this chat',
      'Don’t allow',
    ]);
  });
});

describe('the new-host card', () => {
  it('names the agent and the host, with the whole address beneath', () => {
    act(() =>
      root.render(
        <BrowserHostCard
          request={REQUEST}
          verdict={null}
          onRespond={vi.fn()}
        />,
      ),
    );
    expect(container.textContent).toContain(
      'QA wants to open staging.acme.dev',
    );
    expect(container.textContent).toContain(
      'First visit to this site in this chat.',
    );
    expect(container.textContent).toContain('https://staging.acme.dev/login');
  });

  it('keeps keyboard focus on the answered card’s fold control as it opens and folds', () => {
    act(() =>
      root.render(
        <BrowserHostCard
          request={REQUEST}
          verdict={true}
          onRespond={vi.fn()}
        />,
      ),
    );
    foldToggleOf(container)!.focus();
    for (const expanded of ['true', 'false']) {
      pressFold(container);
      expect(document.activeElement).toBe(foldToggleOf(container));
      expect(document.activeElement?.getAttribute('aria-expanded')).toBe(
        expanded,
      );
    }
  });

  it('sends Allow as a plain verdict', () => {
    const onRespond = vi.fn();
    act(() =>
      root.render(
        <BrowserHostCard
          request={REQUEST}
          verdict={null}
          onRespond={onRespond}
        />,
      ),
    );
    press('Allow');
    expect(onRespond).toHaveBeenCalledWith(true);
  });

  it('sends Don’t allow as a refusal', () => {
    const onRespond = vi.fn();
    act(() =>
      root.render(
        <BrowserHostCard
          request={REQUEST}
          verdict={null}
          onRespond={onRespond}
        />,
      ),
    );
    press('Don’t allow');
    expect(onRespond).toHaveBeenCalledWith(false);
  });

  it('sends Allow in this chat as optionId session', () => {
    const onRespond = vi.fn();
    act(() =>
      root.render(
        <BrowserHostCard
          request={REQUEST}
          verdict={null}
          onRespond={onRespond}
        />,
      ),
    );
    press('Allow in this chat');
    expect(onRespond).toHaveBeenCalledWith(
      true,
      undefined,
      undefined,
      'session',
    );
  });

  it('folds a settled host request to its summary; one press opens its address and verdict', () => {
    act(() =>
      root.render(
        <BrowserHostCard
          request={REQUEST}
          verdict
          verdictOption="Allow in this chat"
          onRespond={vi.fn()}
        />,
      ),
    );
    const summary = settledLineOf(container);
    expect(summary).toContain('You allowed');
    expect(summary).toContain('staging.acme.dev');
    expect(summary).toContain('Allow in this chat');
    expect(container.textContent).not.toContain(REQUEST.url);
    pressFold(container);
    expect(container.textContent).toContain(REQUEST.url);
    expect(container.querySelector('[data-slot="receipt"] button')).toBeNull();
    expect(verdictOf(container).textContent).toContain('You allowed');
    pressFold(container);
    expect(container.textContent).not.toContain(REQUEST.url);
  });

  it('holds both approving buttons behind a hazard acknowledgement', () => {
    act(() =>
      root.render(
        <BrowserHostCard
          request={{ ...REQUEST, url: 'https://staging.acme.dev/‮login' }}
          verdict={null}
          onRespond={vi.fn()}
        />,
      ),
    );
    expect(button('Allow')!.disabled).toBe(true);
    expect(button('Allow in this chat')!.disabled).toBe(true);
    expect(button('Don’t allow')!.disabled).toBe(false);
  });
});

describe('an approval row for browser_host', () => {
  function draw(input: unknown, onRespond = vi.fn()): void {
    act(() =>
      root.render(
        <ApprovalCard
          toolName="browser_host"
          input={input}
          verdict={null}
          onRespond={onRespond}
        />,
      ),
    );
  }

  it('falls back to the permission body for an unreadable input', () => {
    draw({ host: 'staging.acme.dev' });
    expect(container.querySelector('[data-slot="browser-host-card"]')).toBe(
      null,
    );
    expect(container.textContent).toContain('Agent wants to run a tool');
    expect(button('Allow')).toBeDefined();
    expect(button('Don’t allow')).toBeDefined();
  });
});

describe('readBrowserHostRequest', () => {
  it('wants a host, an address and an agent', () => {
    expect(readBrowserHostRequest(REQUEST)).toEqual(REQUEST);
    expect(readBrowserHostRequest({ ...REQUEST, memberName: ' ' })).toBeNull();
    expect(readBrowserHostRequest(null)).toBeNull();
    expect(readBrowserHostRequest('staging.acme.dev')).toBeNull();
  });
});
