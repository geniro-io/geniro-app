// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { McpClientIdDialog } from './mcp-client-id-dialog';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const REDIRECT_URI =
  'http://127.0.0.1:47625/v1/mcp/oauth/callback/figma/with/a/long/path/for/the/window';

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

function render(): void {
  act(() => {
    root.render(
      <McpClientIdDialog
        name="Figma"
        required="Figma needs a client ID before anyone can sign in."
        redirectUri={REDIRECT_URI}
        onSave={vi.fn(() => Promise.resolve())}
        onClose={vi.fn()}
      />,
    );
  });
}

describe('McpClientIdDialog', () => {
  it('shows the whole return address', () => {
    render();

    const address = document.querySelector(
      '[data-slot="mcp-client-id-dialog"] code',
    );
    expect(address?.textContent).toBe(REDIRECT_URI);
  });

  it('labels the copy control with the word Copy and names what it copies', () => {
    render();

    const copy = document.querySelector<HTMLButtonElement>(
      'button[aria-label="Copy return address"]',
    );
    expect(copy?.textContent?.trim()).toBe('Copy');
  });
});
