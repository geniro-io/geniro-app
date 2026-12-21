// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { PUBLISHED_IDENTITIES } from '../__fixtures__/agent-identities';
import {
  aDiscoveredSource,
  aRegistryServer,
} from '../__fixtures__/mcp-registry';
import { AgentIdentityContext } from '../agent-identity';
import { McpAddServerSheet } from './mcp-add-server-sheet';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const MATCH_WAIT_MS = 450;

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
      <AgentIdentityContext.Provider value={PUBLISHED_IDENTITIES}>
        <McpAddServerSheet
          api={api}
          takenNames={new Set(['linear'])}
          readProfiles={() => Promise.resolve([])}
          onAdded={vi.fn()}
          onClose={vi.fn()}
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
    expect(buttonNamed('Add server')).toBeDefined();
  });

  it('docks Cancel and Add server above the on-screen keyboard in the dialog', async () => {
    await renderSheet();
    const row = document.querySelector('[data-keyboard-actions]');
    expect(row?.contains(buttonNamed('Add server') ?? null)).toBe(true);
  });

  it('puts focus in the Name field as it opens', async () => {
    await renderSheet();
    expect(document.activeElement).toBe(fieldOf('#mcp-server-name'));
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

describe('McpAddServerSheet — Also in your CLIs', () => {
  it('names a profile with no name of its own by its folder, and the CLI’s own one Default profile', async () => {
    api.listMatchingMcpCopies.mockResolvedValue({
      copies: [
        aDiscoveredSource({ id: 'own', profile: null }),
        aDiscoveredSource({
          id: 'second',
          profile: '/Users/me/configs/claude/work/',
          ticked: false,
        }),
      ],
    });
    await renderSheet();
    await typeIn('#mcp-server-url', 'https://mcp.example.com/mcp');
    await act(async () => {
      await new Promise<void>((resolve) => {
        setTimeout(resolve, MATCH_WAIT_MS);
      });
    });
    const labels = [...document.querySelectorAll('[role="checkbox"]')].map(
      (box) => box.textContent?.trim(),
    );
    expect(labels).toEqual([
      'Switch off Claude · Default profile’s copy',
      'Switch off Claude · work’s copy',
    ]);
  });
});

describe('McpAddServerSheet — Also in your CLIs on a phone', () => {
  it('draws each copy as a 40px row', async () => {
    api.listMatchingMcpCopies.mockResolvedValue({
      copies: [
        aDiscoveredSource({ id: 'own', profile: null }),
        aDiscoveredSource({ id: 'second', profile: '/Users/me/work/' }),
      ],
    });
    await renderSheet();
    await typeIn('#mcp-server-url', 'https://mcp.example.com/mcp');
    await act(async () => {
      await new Promise<void>((resolve) => {
        setTimeout(resolve, MATCH_WAIT_MS);
      });
    });

    const boxes = [...document.querySelectorAll('[role="checkbox"]')];
    expect(boxes).toHaveLength(2);
    for (const box of boxes) {
      expect(box.className.split(/\s+/)).toContain('max-sm:min-h-touch');
    }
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
    await press(buttonNamed('JSON'));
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
