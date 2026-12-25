// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it } from 'vitest';

import { CardLayoutProvider } from '../components/transcript-card';
import { TranscriptLink } from './transcript-link';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const URL_TEXT = 'https://github.com/geniro-io/geniro-app/pull/752/files';

function linkOf(node: React.ReactNode): HTMLAnchorElement {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => root.render(node));
  const link = container.querySelector<HTMLAnchorElement>('a');
  if (link === null) {
    throw new Error('no link drawn');
  }
  act(() => root.unmount());
  container.remove();
  return link;
}

describe('TranscriptLink', () => {
  it('breaks a long label between words and a spaceless token anywhere, never mid-word first', () => {
    const link = linkOf(
      <TranscriptLink href={URL_TEXT}>test run log</TranscriptLink>,
    );
    expect(link.className).toContain('wrap-anywhere');
    expect(link.className).not.toContain('break-all');
  });

  it('shows the whole address in the manager chat', () => {
    const link = linkOf(
      <TranscriptLink href={URL_TEXT}>{URL_TEXT}</TranscriptLink>,
    );
    expect(link.textContent).toBe(URL_TEXT);
  });

  it('shows a shortened address in the gallery and keeps the full one in its title', () => {
    const link = linkOf(
      <CardLayoutProvider value="gallery">
        <TranscriptLink href={URL_TEXT}>{URL_TEXT}</TranscriptLink>
      </CardLayoutProvider>,
    );
    expect(link.textContent).toBe('github.com/…/files');
    expect(link.getAttribute('title')).toBe(URL_TEXT);
  });
});
