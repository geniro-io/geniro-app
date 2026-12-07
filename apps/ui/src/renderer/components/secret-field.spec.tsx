// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { SecretField } from './secret-field';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let container: HTMLDivElement | null = null;

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => {
    root?.unmount();
  });
  container?.remove();
  root = null;
  container = null;
});

async function renderField(caption?: string | null): Promise<void> {
  await act(async () => {
    root?.render(
      <SecretField
        id="secret"
        aria-label="Key"
        value="sk-demo-0000"
        onChange={() => undefined}
        caption={caption}
      />,
    );
  });
}

function input(): HTMLInputElement {
  const field = container?.querySelector('input');
  if (!field) {
    throw new Error('no input');
  }
  return field;
}

function toggle(): HTMLButtonElement {
  const button = container?.querySelector('button');
  if (!button) {
    throw new Error('no toggle');
  }
  return button;
}

describe('SecretField', () => {
  it('draws the value hidden, shows it on the press and hides it again', async () => {
    await renderField();
    expect(input().type).toBe('password');
    expect(toggle().getAttribute('aria-label')).toBe('Show secret');

    await act(async () => {
      toggle().click();
    });
    expect(input().type).toBe('text');
    expect(toggle().getAttribute('aria-label')).toBe('Hide secret');

    await act(async () => {
      toggle().click();
    });
    expect(input().type).toBe('password');
  });

  it('says where the value is kept, unless told not to', async () => {
    await renderField();
    expect(container?.textContent).toContain('Stored in the macOS Keychain');

    await renderField(null);
    expect(container?.textContent).not.toContain(
      'Stored in the macOS Keychain',
    );
  });
});
