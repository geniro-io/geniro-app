// @vitest-environment jsdom
import { act } from 'react';
import type { Root } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';

import { PUBLISHED_IDENTITIES } from '../__fixtures__/agent-identities';
import { isBusyButton, unsettled } from '../__tests__/busy-button';
import { mountRoots } from '../__tests__/mount-into-document';
import { AgentIdentityContext } from '../agent-identity';
import type { McpSource, McpSourceDocument } from './new-config-profile';
import {
  NewConfigProfileDialog,
  type NewConfigProfileRequest,
} from './new-config-profile-dialog';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;

const SOURCES: McpSource[] = [
  { label: 'Default', configDir: null },
  { label: 'Work', configDir: '/cfg/work' },
];

async function render(
  read: (source: McpSource) => Promise<McpSourceDocument>,
  onCreate: (request: NewConfigProfileRequest) => Promise<void>,
): Promise<void> {
  root = openRoot().root;
  await act(async () => {
    root.render(
      <AgentIdentityContext.Provider value={PUBLISHED_IDENTITIES}>
        <NewConfigProfileDialog
          agent="claude"
          open
          sources={SOURCES}
          readSource={read}
          onCreate={onCreate}
          onClose={() => undefined}
        />
      </AgentIdentityContext.Provider>,
    );
  });
}

const openRoot = mountRoots();

function type(el: HTMLInputElement, value: string): void {
  act(() => {
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      'value',
    )?.set?.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

function button(text: string): HTMLButtonElement {
  const found = [...document.querySelectorAll('button')].find((b) =>
    b.textContent?.includes(text),
  );
  expect(found, `no button "${text}"`).toBeDefined();
  return found!;
}

const click = async (el: HTMLElement): Promise<void> => {
  await act(async () => {
    el.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  });
};

describe('NewConfigProfileDialog', () => {
  it('names the CLI by its published short name in its title and the Create button', async () => {
    await render(
      () =>
        Promise.resolve({
          path: '/home/.claude.json',
          servers: {},
          raw: '{}',
        } as unknown as McpSourceDocument),
      () => Promise.resolve(),
    );

    expect(document.body.textContent).toContain('New Claude configuration');
    expect(document.body.textContent).not.toContain('New claude');
    expect(button('Create and sign in').getAttribute('title')).toContain(
      'opens the Claude sign-in there',
    );
  });

  it('creates with the typed name and only the servers ticked', async () => {
    const onCreate = vi.fn(() => Promise.resolve());
    await render((source) => {
      const servers: Record<
        string,
        Record<string, unknown>
      > = source.configDir === null
        ? { github: { command: 'gh' } }
        : { linear: { url: 'l' } };
      return Promise.resolve({
        path: `${source.configDir ?? '/home'}/.claude.json`,
        servers,
        unavailableReason: null,
      });
    }, onCreate);

    expect(button('Create and sign in').disabled).toBe(true);
    type(
      document.querySelector<HTMLInputElement>('#new-config-profile-name')!,
      '  Client  ',
    );
    await click(button('linear'));
    await click(button('Create and sign in'));

    expect(onCreate).toHaveBeenCalledWith({
      name: 'Client',
      servers: [
        {
          name: 'linear',
          definition: { url: 'l' },
          from: 'Work',
          carriesKeys: false,
        },
      ],
    });
  });

  it('says so when no other configuration defines a server', async () => {
    await render(
      (source) =>
        Promise.resolve({
          path: `/${source.label}`,
          servers: {},
          unavailableReason: null,
        }),
      () => Promise.resolve(),
    );

    expect(
      document.querySelector('[data-slot="no-mcp-servers"]'),
    ).not.toBeNull();
  });

  it('offers nothing to tick when every configuration reads one shared MCP file', async () => {
    await render(
      () =>
        Promise.resolve({
          path: '/home/.cursor/mcp.json',
          servers: { notion: { url: 'n' } },
          unavailableReason: null,
        }),
      () => Promise.resolve(),
    );

    expect(
      document.querySelector('[data-slot="mcp-servers-shared"]'),
    ).not.toBeNull();
    expect(
      [...document.querySelectorAll('button')].some((b) =>
        b.textContent?.includes('notion'),
      ),
    ).toBe(false);
  });

  it('spins on Create and sign in, keeping its label and its focus, while the configuration is made', async () => {
    const pending = unsettled();
    const onCreate = vi.fn(() => pending.promise);
    await render(
      () =>
        Promise.resolve({ path: '/p', servers: {}, unavailableReason: null }),
      onCreate,
    );
    type(
      document.querySelector<HTMLInputElement>('#new-config-profile-name')!,
      'Work',
    );
    const create = button('Create and sign in');
    create.focus();

    await click(create);

    expect(isBusyButton(create)).toBe(true);
    expect(create.textContent).toBe('Create and sign in');
    expect(document.activeElement).toBe(create);
    await click(create);
    expect(onCreate).toHaveBeenCalledTimes(1);
    await act(async () => pending.settle(undefined));
  });

  it('keeps Create and sign in busy when the name is cleared while the configuration is made', async () => {
    const pending = unsettled();
    await render(
      () =>
        Promise.resolve({ path: '/p', servers: {}, unavailableReason: null }),
      vi.fn(() => pending.promise),
    );
    const name = document.querySelector<HTMLInputElement>(
      '#new-config-profile-name',
    )!;
    type(name, 'Work');
    const create = button('Create and sign in');
    create.focus();

    await click(create);
    type(name, '');

    expect(isBusyButton(create)).toBe(true);
    expect(document.activeElement).toBe(create);
    await act(async () => pending.settle(undefined));
  });

  it('keeps the dialog open with the reason when creating fails', async () => {
    await render(
      () =>
        Promise.resolve({ path: '/p', servers: {}, unavailableReason: null }),
      () => Promise.reject(new Error('disk full')),
    );
    type(
      document.querySelector<HTMLInputElement>('#new-config-profile-name')!,
      'Work',
    );

    await click(button('Create and sign in'));

    expect(document.querySelector('[role="alert"]')?.textContent).toBe(
      'disk full',
    );
    expect(button('Create and sign in').disabled).toBe(false);
  });
});
