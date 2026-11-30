// @vitest-environment jsdom
import { KeyRound, Settings } from 'lucide-react';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { CardLayoutProvider } from '../components/transcript-card';
import { Button } from '../components/ui/button';
import { NoticeCard } from './notice-card';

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

function draw(node: React.ReactElement): HTMLElement {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root!.render(node);
  });
  return container;
}

function signInCard(onDismiss: () => void): React.ReactElement {
  return (
    <NoticeCard
      slot="agent-sign-in"
      kind="agent-sign-in"
      icon={KeyRound}
      label="Sign-in needed"
      heading="Claude is signed out"
      galleryIcon={Settings}
      galleryMeta="Settings"
      actions={<Button type="button">Sign in to claude</Button>}
      onDismiss={onDismiss}>
      <p>Threads that use claude cannot start a turn until you sign in.</p>
    </NoticeCard>
  );
}

describe('NoticeCard in the gallery', () => {
  it('draws the Settings word as its meta, the actions in the footer and Dismiss last', () => {
    const el = draw(
      <CardLayoutProvider value="gallery">
        {signInCard(vi.fn())}
      </CardLayoutProvider>,
    );
    expect(
      el.querySelector('[data-slot="agent-sign-in-label"]')?.textContent,
    ).toBe('Settings');
    const footer = el.querySelector<HTMLElement>(
      '[data-slot="transcript-card-footer"]',
    )!;
    expect(footer.dataset.layout).toBe('gallery');
    expect(
      [...footer.querySelectorAll('button')].map((b) => b.textContent),
    ).toEqual(['Sign in to claude', 'Dismiss']);
    expect(footer.lastElementChild?.getAttribute('data-slot')).toBe(
      'agent-sign-in-dismiss',
    );
  });
});

describe('NoticeCard in the manager chat', () => {
  it('keeps its header word and Dismiss, with the attention bar and no footer or actions', () => {
    const el = draw(
      <CardLayoutProvider value="chat">
        {signInCard(vi.fn())}
      </CardLayoutProvider>,
    );
    expect(
      el.querySelector('[data-slot="agent-sign-in-label"]')?.textContent,
    ).toBe('Sign-in needed');
    expect(el.querySelector('[data-slot="attention-bar"]')).not.toBeNull();
    expect(el.querySelector('[data-slot="transcript-card-footer"]')).toBeNull();
    expect(el.textContent).not.toContain('Sign in to claude');
    expect(
      el.querySelector('[data-slot="agent-sign-in-dismiss"]'),
    ).not.toBeNull();
  });
});
