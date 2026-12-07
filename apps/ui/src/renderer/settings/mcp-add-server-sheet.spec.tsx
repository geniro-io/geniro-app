// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { McpAddServerSheet } from './mcp-add-server-sheet';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let container: HTMLDivElement | null = null;
let api: ReturnType<typeof makeApi>;

function makeApi() {
  return {
    addMcpRegistryServer: vi.fn(),
    listMatchingMcpCopies: vi.fn().mockResolvedValue({ copies: [] }),
    setMcpRegistryServerCopy: vi.fn(),
  };
}

async function renderSheet(): Promise<void> {
  await act(async () => {
    root?.render(
      <McpAddServerSheet
        api={api}
        takenNames={new Set(['linear'])}
        readProfiles={() => Promise.resolve([])}
        onAdded={vi.fn()}
        onClose={vi.fn()}
      />,
    );
  });
}

function fieldOf(selector: string): HTMLInputElement {
  const found = document.querySelector<HTMLInputElement>(selector);
  if (found === null) {
    throw new Error(`no field ${selector}`);
  }
  return found;
}

async function typeIn(selector: string, value: string): Promise<void> {
  const setValue = Object.getOwnPropertyDescriptor(
    HTMLInputElement.prototype,
    'value',
  )?.set;
  const field = fieldOf(selector);
  await act(async () => {
    setValue?.call(field, value);
    field.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

function buttonNamed(label: string): HTMLButtonElement | undefined {
  return [...document.querySelectorAll('button')].find(
    (button) => button.textContent?.trim() === label,
  );
}

async function press(element: HTMLElement | undefined): Promise<void> {
  if (element === undefined) {
    throw new Error('button not found');
  }
  await act(async () => {
    element.click();
  });
}

function switchNamed(label: string): HTMLElement {
  const found = [
    ...document.querySelectorAll<HTMLElement>('[role="switch"]'),
  ].find((element) => element.getAttribute('aria-label') === label);
  if (found === undefined) {
    throw new Error(`no switch ${label}`);
  }
  return found;
}

beforeEach(() => {
  api = makeApi();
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
  vi.restoreAllMocks();
});

describe('McpAddServerSheet — the name', () => {
  it('takes no more than 32 characters', async () => {
    await renderSheet();

    expect(fieldOf('#mcp-server-name').maxLength).toBe(32);
  });

  it('shows a name that is not valid as soon as it is typed, and says Agents call it mcp.<name> only for a valid one', async () => {
    await renderSheet();

    await typeIn('#mcp-server-name', 'QA Bad');
    expect(document.body.textContent).toContain(
      'Use lowercase letters and digits, joined by - or _, up to 32 characters.',
    );
    expect(document.body.textContent).toContain('mcp.<name>');
    expect(document.body.textContent).not.toContain('mcp.QA Bad');

    await typeIn('#mcp-server-name', 'qa-bad');
    expect(document.body.textContent).toContain('Agents call it mcp.qa-bad');
    expect(document.body.textContent).not.toContain('Use lowercase letters');
  });
});

describe('McpAddServerSheet — a variable’s Secret switch', () => {
  it('ticks Secret for a name that looks like a key as it is typed, until the switch is set by hand', async () => {
    await renderSheet();
    await press(buttonNamed('Command'));
    await press(buttonNamed('Add variable'));

    await typeIn('input[aria-label="Variable name"]', 'GITHUB_TOKEN');
    expect(switchNamed('Secret').getAttribute('aria-checked')).toBe('true');

    await press(switchNamed('Secret'));
    expect(switchNamed('Secret').getAttribute('aria-checked')).toBe('false');

    await typeIn('input[aria-label="Variable name"]', 'GITHUB_TOKEN_OLD');
    expect(switchNamed('Secret').getAttribute('aria-checked')).toBe('false');
  });
});
