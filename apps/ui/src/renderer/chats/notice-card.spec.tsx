// @vitest-environment jsdom
import { KeyRound, Settings } from 'lucide-react';
import { describe, expect, it, vi } from 'vitest';

import { mountIntoDocument } from '../__tests__/mount-into-document';
import { CardLayoutProvider } from '../components/transcript-card';
import { Button } from '../components/ui/button';
import { NoticeCard } from './notice-card';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const draw = mountIntoDocument();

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
