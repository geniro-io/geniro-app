// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { PUBLISHED_IDENTITIES } from '../__fixtures__/agent-identities';
import { aRegistryServer } from '../__fixtures__/mcp-registry';
import {
  DIALOG_EXITS,
  fieldValue,
  leaveAsked,
  pressButton,
  typeInto,
} from '../__tests__/dialog-exits';
import { AgentIdentityContext } from '../agent-identity';
import { McpAddServerSheet } from './mcp-add-server-sheet';
import type { McpAddInitial } from './mcp-server-draft';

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

async function renderSheet(
  onClose: () => void = vi.fn(),
  initial?: McpAddInitial,
): Promise<void> {
  await act(async () => {
    root?.render(
      <AgentIdentityContext.Provider value={PUBLISHED_IDENTITIES}>
        <McpAddServerSheet
          api={api}
          takenNames={new Set(['linear'])}
          readProfiles={() => Promise.resolve([])}
          onAdded={vi.fn()}
          onClose={onClose}
          initial={initial}
        />
      </AgentIdentityContext.Provider>,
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

describe('McpAddServerSheet — its container', () => {
  it('adds in a centered dialog, not the side sheet', async () => {
    await renderSheet();
    expect(document.querySelector('[role="dialog"]')).not.toBeNull();
    expect(document.querySelector('[data-slot="side-sheet"]')).toBeNull();
    expect(buttonNamed('Add')).toBeDefined();
  });

  it('holds the dialog’s close while the server is being added', async () => {
    api.addMcpRegistryServer.mockReturnValue(new Promise(() => {}));
    await renderSheet();
    await typeIn('#mcp-server-name', 'notion');
    await press(buttonNamed('Program on this Mac'));
    await typeIn('#mcp-server-command', 'npx notion-mcp');
    // Add waits for the look for matching copies to answer.
    await vi.waitFor(async () => {
      await act(async () => {
        await new Promise((resolve) => {
          setTimeout(resolve, 50);
        });
      });
      expect(buttonNamed('Add')?.disabled).toBe(false);
    });

    await press(buttonNamed('Add'));

    expect(api.addMcpRegistryServer).toHaveBeenCalled();
    expect(
      document
        .querySelector('[role="dialog"] button[aria-label="Close"]')
        ?.getAttribute('aria-disabled'),
    ).toBe('true');
  });

  it('edits in the side sheet, not a dialog', async () => {
    await act(async () => {
      root?.render(
        <McpAddServerSheet
          api={{ ...api, editMcpRegistryServer: vi.fn() }}
          editing={aRegistryServer({ name: 'notion' })}
          takenNames={new Set(['notion'])}
          readProfiles={() => Promise.resolve([])}
          onAdded={vi.fn()}
          onClose={vi.fn()}
        />,
      );
    });
    expect(document.querySelector('[data-slot="side-sheet"]')).not.toBeNull();
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(document.querySelector('[data-keyboard-actions]')).toBeNull();
  });
});

describe('McpAddServerSheet — the name', () => {
  it('takes no more than 32 characters', async () => {
    await renderSheet();

    expect(fieldOf('#mcp-server-name').maxLength).toBe(32);
  });
});

describe('McpAddServerSheet — a variable’s Secret switch', () => {
  it('ticks Secret for a name that looks like a key as it is typed, until the switch is set by hand', async () => {
    await renderSheet();
    await press(buttonNamed('Program on this Mac'));
    await press(buttonNamed('For developers'));
    await press(buttonNamed('Add variable'));

    await typeIn('input[aria-label="Variable name"]', 'GITHUB_TOKEN');
    expect(switchNamed('Secret').getAttribute('aria-checked')).toBe('true');

    await press(switchNamed('Secret'));
    expect(switchNamed('Secret').getAttribute('aria-checked')).toBe('false');

    await typeIn('input[aria-label="Variable name"]', 'GITHUB_TOKEN_OLD');
    expect(switchNamed('Secret').getAttribute('aria-checked')).toBe('false');
  });

  it('keeps the same field under the caret when the value turns out to be a reference', async () => {
    await renderSheet();
    await press(buttonNamed('Program on this Mac'));
    await press(buttonNamed('For developers'));
    await press(buttonNamed('Add variable'));
    await typeIn('input[aria-label="Variable name"]', 'GITHUB_TOKEN');
    const field = fieldOf('input[aria-label="Secret value"]');

    await typeIn('input[aria-label="Secret value"]', '${MY_TOKEN}');

    expect(switchNamed('Secret').getAttribute('aria-checked')).toBe('false');
    expect(fieldOf('input[aria-label="Value"]')).toBe(field);
  });
});

describe('McpAddServerSheet — editing a server', () => {
  const server = aRegistryServer({
    name: 'notion',
    hash: 'h-notion',
    definition: {
      kind: 'remote',
      url: 'https://mcp.notion.com/mcp',
      headers: { Authorization: { secret: true } },
      auth: 'key',
    },
    secretNames: { env: [], headers: ['Authorization'] },
  });

  async function renderEdit(
    onSaved: (saved: unknown) => void,
  ): Promise<ReturnType<typeof vi.fn>> {
    const edit = vi.fn().mockResolvedValue({ ...server, hash: 'h-2' });
    await act(async () => {
      root?.render(
        <McpAddServerSheet
          api={{ ...api, editMcpRegistryServer: edit }}
          editing={server}
          takenNames={new Set(['notion'])}
          readProfiles={() => Promise.resolve([])}
          onAdded={vi.fn()}
          onSaved={onSaved}
          onClose={vi.fn()}
        />,
      );
    });
    return edit;
  }

  it('saves against the version read, keeping the stored key unless one is typed', async () => {
    const onSaved = vi.fn();
    const edit = await renderEdit(onSaved);
    expect(fieldOf('#mcp-server-url').value).toBe('https://mcp.notion.com/mcp');
    expect(fieldOf('#mcp-server-key').value).toBe('');

    await typeIn('#mcp-server-url', 'https://mcp.notion.com/v2/mcp');
    await press(buttonNamed('Save'));

    expect(edit).toHaveBeenCalledWith({
      scope: 'global',
      name: 'notion',
      mcpServerEditRequestDto: {
        kind: 'remote',
        url: 'https://mcp.notion.com/v2/mcp',
        auth: 'key',
        headers: { Authorization: { value: null, secret: true } },
        baseHash: 'h-notion',
      },
    });
    expect(api.addMcpRegistryServer).not.toHaveBeenCalled();
    expect(onSaved).toHaveBeenCalledWith(
      expect.objectContaining({ hash: 'h-2' }),
    );
  });

  it('shows the stored key as {"secret": true} in JSON, and saves what the JSON says', async () => {
    const edit = await renderEdit(vi.fn());
    await press(buttonNamed('Edit as JSON'));
    const json =
      document.querySelector<HTMLTextAreaElement>('#mcp-server-json')!;
    expect(JSON.parse(json.value).headers).toEqual({
      Authorization: { secret: true },
    });
    const setValue = Object.getOwnPropertyDescriptor(
      HTMLTextAreaElement.prototype,
      'value',
    )?.set;
    await act(async () => {
      setValue?.call(
        json,
        JSON.stringify({
          url: 'https://mcp.notion.com/mcp',
          transport: 'sse',
          headers: { Authorization: { secret: true } },
          auth: 'key',
        }),
      );
      json.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await press(buttonNamed('Save'));

    expect(edit.mock.calls[0]?.[0].mcpServerEditRequestDto).toEqual({
      kind: 'remote',
      url: 'https://mcp.notion.com/mcp',
      transport: 'sse',
      headers: { Authorization: { value: null, secret: true } },
      auth: 'key',
      baseHash: 'h-notion',
    });
  });
});

describe.each(DIALOG_EXITS)(
  'Add a connection — leaving through $exit',
  ({ leave }) => {
    it.each([
      ['#mcp-server-name', 'tracker'],
      ['#mcp-server-url', 'https://mcp.example.com/mcp'],
    ])(
      'asks before it drops what was typed into %s, keeps it and closes on Leave',
      async (selector, text) => {
        const onClose = vi.fn();
        await renderSheet(onClose);
        typeInto(selector, text);

        leave();
        expect(leaveAsked()).toBe(true);
        pressButton('Keep editing');
        expect(onClose).not.toHaveBeenCalled();
        expect(fieldValue(selector)).toBe(text);

        leave();
        pressButton('Leave');
        expect(onClose).toHaveBeenCalledTimes(1);
      },
    );

    it('asks about a secret key typed with nothing else', async () => {
      const onClose = vi.fn();
      await renderSheet(onClose, {
        name: 'linear',
        kind: 'remote',
        signIn: 'key',
      });
      typeInto('#mcp-server-key', 'sk-typed-by-hand');

      leave();

      expect(leaveAsked()).toBe(true);
      expect(onClose).not.toHaveBeenCalled();
    });

    it('asks about JSON pasted into an otherwise empty form', async () => {
      const onClose = vi.fn();
      await renderSheet(onClose);
      pressButton('Paste JSON instead');
      typeInto('#mcp-server-json', '{ "url": "https://mcp.example.com/mcp" }');

      leave();

      expect(leaveAsked()).toBe(true);
      expect(onClose).not.toHaveBeenCalled();
    });

    it('closes at once over the server it was opened for', async () => {
      const onClose = vi.fn();
      await renderSheet(onClose, {
        name: 'linear',
        kind: 'remote',
        signIn: 'key',
      });

      leave();

      expect(leaveAsked()).toBe(false);
      expect(onClose).toHaveBeenCalledTimes(1);
    });
  },
);

it('drops a typed connection on Cancel without asking', async () => {
  const onClose = vi.fn();
  await renderSheet(onClose);
  typeInto('#mcp-server-name', 'tracker');

  pressButton('Cancel');

  expect(leaveAsked()).toBe(false);
  expect(onClose).toHaveBeenCalledTimes(1);
});
