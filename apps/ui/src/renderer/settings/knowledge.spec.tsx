// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  applySettingsDeepPatch,
  DEFAULT_SETTINGS,
  type KnowledgeSettings,
  type Settings,
  type SettingsDeepPatch,
} from '../../shared/contracts';
import { createPreloadStub } from '../__fixtures__/preload-stub';
import { runtime } from '../__tests__/remote-runtime';
import type { DaemonApis } from '../daemon-api';
import { KNOWLEDGE_SETTINGS } from './catalog/knowledge';
import { Knowledge } from './knowledge';

const narrow = vi.hoisted(() => ({ phone: false }));
vi.mock('../components/use-narrow-viewport', () => ({
  useNarrowViewport: () => narrow.phone,
}));
vi.mock('../remote/remote-session', async (importOriginal) =>
  (await import('../__tests__/remote-runtime')).remoteSessionAsRuntime(
    importOriginal,
  ),
);

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;
let writes: SettingsDeepPatch[];

function install(knowledge: KnowledgeSettings): void {
  writes = [];
  let stored: Settings = { ...DEFAULT_SETTINGS, knowledge };
  window.geniro = createPreloadStub({
    getSettings: () => Promise.resolve(stored),
    updateSettings: (patch) => {
      writes.push(patch);
      stored = { ...stored, ...patch };
      return Promise.resolve(stored);
    },
    patchSettings: (patch) => {
      writes.push(patch);
      stored = applySettingsDeepPatch(stored, patch);
      return Promise.resolve(stored);
    },
  });
}

async function settle(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => {
      setTimeout(resolve, 0);
    });
  });
}

async function render(
  onOpenKnowledge?: () => void,
  apis: DaemonApis | null = null,
): Promise<void> {
  await act(async () => {
    root.render(
      <Knowledge apis={apis} client={null} onOpenKnowledge={onOpenKnowledge} />,
    );
  });
  await settle();
}

async function press(target: HTMLElement): Promise<void> {
  await act(async () => {
    target.click();
  });
  await settle();
}

function switchOf(): HTMLButtonElement {
  return container.querySelector<HTMLButtonElement>(
    '#settings-knowledge-enabled',
  )!;
}

function agentWritesGroup(): HTMLElement {
  return container.querySelector<HTMLElement>(
    '[role="group"][aria-label="Agent writes"]',
  )!;
}

function agentWritesOptions(): HTMLButtonElement[] {
  return [...agentWritesGroup().querySelectorAll<HTMLButtonElement>('button')];
}

function agentWritesOption(label: string): HTMLButtonElement {
  return agentWritesOptions().find(
    (option) => option.textContent?.trim() === label,
  )!;
}

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe('Knowledge settings', () => {
  it('shows a failed first read with Retry, and reads again on it', async () => {
    install(DEFAULT_SETTINGS.knowledge);
    const read = vi
      .fn()
      .mockRejectedValueOnce(new Error('no settings'))
      .mockResolvedValue({ ...DEFAULT_SETTINGS });
    window.geniro = createPreloadStub({ getSettings: read });
    await render();

    expect(container.querySelector('[data-slot="load-failed"]')).not.toBeNull();
    const retry = [...container.querySelectorAll('button')].find(
      (b) => b.textContent === 'Retry',
    )!;
    await press(retry);

    expect(switchOf()).not.toBeNull();
  });

  it('disables the agent-writes choice while agent knowledge is off', async () => {
    install({ enabled: false, agentWrites: 'review' });
    await render();

    expect(switchOf().getAttribute('aria-checked')).toBe('false');
    expect(agentWritesOptions().every((option) => option.disabled)).toBe(true);
  });

  it('turning agent knowledge off saves that alone and keeps the choice', async () => {
    install({ enabled: true, agentWrites: 'direct' });
    await render();

    await press(switchOf());

    expect(writes).toEqual([{ knowledge: { enabled: false } }]);
    expect(agentWritesOptions().every((option) => option.disabled)).toBe(true);
  });

  it('saves the picked way of writing', async () => {
    install({ enabled: true, agentWrites: 'direct' });
    await render();

    await press(agentWritesOption('Wait for my review'));

    expect(writes).toEqual([{ knowledge: { agentWrites: 'review' } }]);
  });
});

describe('Knowledge settings — a phone’s width', () => {
  it('stands the Agent writes choice straight in its row, so it can shrink to the screen', async () => {
    install(DEFAULT_SETTINGS.knowledge);
    await render();

    const row = agentWritesGroup().closest('[data-slot="settings-panel-row"]')!;
    expect(agentWritesGroup().parentElement!.parentElement).toBe(row);
  });
});

describe('Knowledge settings — a narrow window', () => {
  afterEach(() => {
    narrow.phone = false;
    runtime.remote = false;
  });

  it('keeps the three segments on a Mac window zoomed narrow', async () => {
    narrow.phone = true;
    install(DEFAULT_SETTINGS.knowledge);
    await render();

    expect(agentWritesOptions()).toHaveLength(3);
    expect(container.querySelector('[role="combobox"]')).toBeNull();
  });

  it('shows a paired phone the chosen way of writing on one line and saves another from its sheet', async () => {
    narrow.phone = true;
    runtime.remote = true;
    install({ enabled: true, agentWrites: 'direct' });
    await render();

    const trigger = container.querySelector<HTMLButtonElement>(
      '[role="combobox"][aria-label="Agent writes"]',
    )!;
    expect(trigger.textContent).toBe('Saved at once');
    await press(trigger);
    const option = [
      ...document.querySelectorAll<HTMLButtonElement>(
        '[data-slot="bottom-sheet"] [role="option"]',
      ),
    ].find((button) => button.textContent === 'Wait for my review')!;
    await press(option);

    expect(writes).toEqual([{ knowledge: { agentWrites: 'review' } }]);
  });
});

describe('Knowledge settings — words', () => {
  it('calls listing a document by the name of its switch, never an index', () => {
    const { agentKnowledge, agentWrites } = KNOWLEDGE_SETTINGS;

    expect(agentWrites.hint).toContain('List it in every new chat');
    expect(`${agentKnowledge.hint} ${agentWrites.hint}`).not.toContain('index');
  });
});

describe('Knowledge settings — documents', () => {
  it('opens the Knowledge page from the Documents row', async () => {
    install({ enabled: true, agentWrites: 'review' });
    const onOpenKnowledge = vi.fn();
    await render(onOpenKnowledge);

    const open = [
      ...container.querySelectorAll<HTMLButtonElement>('button'),
    ].find((button) => button.textContent?.trim() === 'Open Knowledge')!;
    await press(open);

    expect(onOpenKnowledge).toHaveBeenCalledTimes(1);
  });
});
