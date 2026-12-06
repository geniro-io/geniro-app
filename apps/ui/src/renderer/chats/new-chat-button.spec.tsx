// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { RunConfig } from '../../shared/contracts';
import { NewChatButton } from './new-chat-button';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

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
  vi.restoreAllMocks();
  vi.useRealTimers();
});

function config(over: Partial<RunConfig> = {}): RunConfig {
  return {
    id: 'rc-1',
    name: 'Geniro app',
    cwd: '/Users/dev/geniro-app',
    branch: null,
    target: 'claude',
    model: null,
    effort: null,
    contextWindow: null,
    modelParameters: {},
    approval: null,
    configDir: null,
    ...over,
  };
}

const PROJECTS = [
  { id: 'p-app', name: 'Geniro', folder: '/Users/dev/geniro-app' },
  { id: 'p-site', name: 'Website', folder: '/Users/dev/site' },
];

function render(
  configs: RunConfig[] = [config()],
  projects = PROJECTS,
): {
  onNewChat: ReturnType<typeof vi.fn>;
  onApply: ReturnType<typeof vi.fn>;
  onCreate: ReturnType<typeof vi.fn>;
  onManage: ReturnType<typeof vi.fn>;
} {
  const handles = {
    onNewChat: vi.fn(),
    onApply: vi.fn(),
    onCreate: vi.fn(),
    onManage: vi.fn(),
  };
  act(() => {
    root.render(
      <NewChatButton configs={configs} projects={projects} {...handles} />,
    );
  });
  return handles;
}

const plus = (): HTMLButtonElement =>
  container.querySelector<HTMLButtonElement>('[aria-label="New chat"]')!;

const rows = (): HTMLElement[] => [
  ...document.querySelectorAll<HTMLElement>('[role="option"]'),
];

const arrow = (): HTMLButtonElement =>
  container.querySelector<HTMLButtonElement>(
    '[aria-label="Saved configurations"]',
  )!;

/** The arrow is the menu's one way in. */
function openMenu(): void {
  act(() => {
    arrow().dispatchEvent(new MouseEvent('click', { bubbles: true }));
  });
}

function click(el: HTMLElement): void {
  act(() => {
    el.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  });
}

describe('NewChatButton', () => {
  it('a plain click starts a new chat and opens nothing', () => {
    // The + keeps its one-click meaning. If a click opened the menu instead,
    // the commonest act in the sidebar would cost a second decision.
    const { onNewChat, onApply } = render();

    click(plus());

    expect(onNewChat).toHaveBeenCalledTimes(1);
    expect(onApply).not.toHaveBeenCalled();
    expect(rows()).toHaveLength(0);
  });

  it('the arrow reveals the saved configurations', () => {
    render([
      config({ id: 'a', name: 'Geniro app' }),
      config({ id: 'b', name: 'Sibling repo', target: 'cursor-agent' }),
    ]);

    openMenu();

    const labels = rows().map((row) => row.textContent);
    expect(labels.some((l) => l?.includes('Geniro app'))).toBe(true);
    expect(labels.some((l) => l?.includes('Sibling repo'))).toBe(true);
  });

  it('tags the arrow for the practice tour', () => {
    render();

    expect(arrow().getAttribute('data-tour')).toBe('new-chat-menu');
  });

  it('groups the configurations under their projects, the unbound ones last', () => {
    render([
      config({ id: 'a', name: 'Site main', projectId: 'p-site' }),
      config({ id: 'b', name: 'Loose', projectId: null }),
      config({ id: 'c', name: 'App main', projectId: 'p-app' }),
      config({ id: 'd', name: 'Site preview', projectId: 'p-site' }),
    ]);

    openMenu();

    const groups = [
      ...document.querySelectorAll<HTMLElement>('[data-slot="menu-group"]'),
    ]
      .map((group) => ({
        heading:
          group.querySelector('[data-slot="menu-group-heading"]')
            ?.textContent ?? null,
        rows: [...group.querySelectorAll('[role="option"]')].map(
          (row) => row.textContent,
        ),
      }))
      .filter((group) => group.heading !== null);
    expect(groups.map((group) => group.heading)).toEqual([
      'Website',
      'Geniro',
      'No project',
    ]);
    expect(groups[0]!.rows.join('|')).toMatch(/Site main.*\|.*Site preview/);
    expect(groups[2]!.rows.join('|')).toContain('Loose');
  });

  it('picking a row hands back that whole configuration', () => {
    // The WHOLE record, not its id — the caller applies every field, and a
    // menu handing back `{id}` alone would satisfy a laxer assertion.
    const wanted = config({ id: 'b', name: 'Sibling repo' });
    const { onApply } = render([
      config({ id: 'a', name: 'Geniro app' }),
      wanted,
    ]);

    openMenu();
    click(rows().find((r) => r.textContent?.includes('Sibling repo'))!);

    expect(onApply).toHaveBeenCalledWith(wanted);
  });

  it('offers creating a configuration from the same menu', () => {
    // The row replaces the separate bookmark button: everything about how a
    // new chat starts is reached from the control that starts one.
    const { onCreate, onApply } = render();

    openMenu();
    click(rows().find((r) => r.textContent?.includes('New configuration'))!);

    expect(onCreate).toHaveBeenCalledTimes(1);
    expect(onApply).not.toHaveBeenCalled();
  });

  it('offers managing them, but only once there is one to manage', () => {
    const { onManage } = render();
    openMenu();
    click(
      rows().find((r) => r.textContent?.includes('Manage configurations'))!,
    );
    expect(onManage).toHaveBeenCalledTimes(1);

    act(() => root.unmount());
    container.remove();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);

    render([]);
    openMenu();
    const labels = rows().map((row) => row.textContent);
    // Nothing to manage yet, so the row that would open an empty list is gone —
    // while creating the first one stays offered.
    expect(labels.some((l) => l?.includes('Manage configurations'))).toBe(
      false,
    );
    expect(labels.some((l) => l?.includes('New configuration'))).toBe(true);
  });

  it('the keyboard can reach the configurations too', () => {
    // The left half's own click is the new thread, so the arrow is the way in:
    // a real button in the tab order, which Enter and Space press.
    render();

    expect(arrow().tagName).toBe('BUTTON');
    expect(arrow().tabIndex).toBe(0);
    expect(arrow().getAttribute('aria-haspopup')).toBe('menu');
    openMenu();
    expect(arrow().getAttribute('aria-expanded')).toBe('true');
    expect(rows().length).toBeGreaterThan(0);
  });

  it('draws no bookmark button beside the split button', () => {
    render();
    expect(
      [...container.querySelectorAll('button')].map((b) =>
        b.getAttribute('aria-label'),
      ),
    ).toEqual(['New chat', 'Saved configurations']);
  });

  it('does not open on hover', () => {
    render();
    act(() => {
      arrow().dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    });
    expect(rows()).toHaveLength(0);
  });
});

describe('NewChatButton on a touch screen', () => {
  it('reaches the saved configurations from the arrow, the phone’s way in', () => {
    const { onApply } = render();
    openMenu();
    click(rows()[0]!);
    expect(onApply).toHaveBeenCalledTimes(1);
  });

  it('closes the menu again from the same button', () => {
    render();
    const button = arrow();
    const press = (): void => {
      act(() => {
        button.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
      });
      click(button);
    };

    press();
    expect(rows().length).toBeGreaterThan(0);
    press();
    expect(rows()).toHaveLength(0);
  });

  it('lets every OTHER open menu see its press, so they still close', () => {
    render();
    const seen = vi.fn();
    document.addEventListener('mousedown', seen);
    act(() => {
      container
        .querySelector('[aria-label="Saved configurations"]')!
        .dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    });
    document.removeEventListener('mousedown', seen);

    expect(seen).toHaveBeenCalledTimes(1);
  });
});
