// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  DEFAULT_SETTINGS,
  type KnowledgeSettings,
  type Settings,
} from '../../shared/contracts';
import { createPreloadStub } from '../__fixtures__/preload-stub';
import type { DaemonApis } from '../daemon-api';
import { Knowledge } from './knowledge';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;
let writes: Partial<Settings>[];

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

function countsApis(counts: { active: number; waiting: number }): DaemonApis {
  return {
    knowledge: {
      knowledgeCounts: vi.fn().mockResolvedValue({ ...counts, places: [] }),
    },
  } as unknown as DaemonApis;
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
  it('names what loads before settings are read, and draws no switch', async () => {
    window.geniro = createPreloadStub({
      getSettings: () =>
        new Promise<never>(() => {
          // never settles
        }),
    });
    await render();

    expect(container.querySelector('[role="status"]')?.textContent).toBe(
      'Loading knowledge settings…',
    );
    expect(switchOf()).toBeNull();
  });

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

  it('keeps the agent-writes choice live while agent knowledge is on', async () => {
    install({ enabled: true, agentWrites: 'direct' });
    await render();

    expect(agentWritesOptions().some((option) => option.disabled)).toBe(false);
  });

  it('turning agent knowledge off saves that alone and keeps the choice', async () => {
    install({ enabled: true, agentWrites: 'direct' });
    await render();

    await press(switchOf());

    expect(writes).toEqual([
      { knowledge: { enabled: false, agentWrites: 'direct' } },
    ]);
    expect(agentWritesOptions().every((option) => option.disabled)).toBe(true);
  });

  it('offers the three ways an agent may write, in the approved words', async () => {
    install({ enabled: true, agentWrites: 'review' });
    await render();

    expect(
      agentWritesOptions().map((option) => option.textContent?.trim()),
    ).toEqual(['Saved at once', 'Wait for my review', 'Agents only read']);
    expect(
      agentWritesOption('Wait for my review').getAttribute('aria-pressed'),
    ).toBe('true');
  });

  it('saves the picked way of writing', async () => {
    install({ enabled: true, agentWrites: 'direct' });
    await render();

    await press(agentWritesOption('Wait for my review'));

    expect(writes).toEqual([
      { knowledge: { enabled: true, agentWrites: 'review' } },
    ]);
  });

  it('says what each row does', async () => {
    install({ enabled: true, agentWrites: 'review' });
    await render();

    expect(container.textContent).toContain(
      'Agents read your guides and checklists before they work.',
    );
    expect(container.textContent).toContain(
      'Wait for my review: a new document or change waits for you first.',
    );
    expect(container.textContent).not.toContain(
      "Saved at once: agents find an agent's document",
    );
    await act(async () =>
      container
        .querySelector<HTMLButtonElement>(
          'button[aria-label="About Agent writes"]',
        )!
        .click(),
    );
    expect(document.body.textContent).toContain(
      'nothing changes until you approve it',
    );
  });
});

describe('Knowledge settings — documents', () => {
  it('reads its counts line from the same counts the rail reads', async () => {
    install({ enabled: true, agentWrites: 'review' });
    await render(() => undefined, countsApis({ active: 12, waiting: 2 }));

    expect(container.textContent).toContain(
      '12 documents · 2 waiting for review',
    );
    expect(container.textContent).not.toContain(
      'The documents themselves: read, edit and review what agents propose.',
    );
  });

  it('keeps the plain sentence until the counts load', async () => {
    install({ enabled: true, agentWrites: 'review' });
    await render(() => undefined);

    expect(container.textContent).toContain(
      'The documents themselves: read, edit and review what agents propose.',
    );
  });

  it('gives the Open Knowledge button the Documents hint as its title, with no "?"', async () => {
    install({ enabled: true, agentWrites: 'review' });
    await render(() => undefined);

    const open = [
      ...container.querySelectorAll<HTMLButtonElement>('button'),
    ].find((button) => button.textContent?.trim() === 'Open Knowledge')!;
    expect(open.getAttribute('title')).toContain(
      'Knowledge documents are longer notes',
    );
    expect(
      container.querySelector('button[aria-label="About Documents"]'),
    ).toBeNull();
  });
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

  it('leaves the Documents row out when there is no Knowledge page to open', async () => {
    install({ enabled: true, agentWrites: 'review' });
    await render();

    expect(container.textContent).not.toContain('Documents');
    expect(container.textContent).not.toContain('Open Knowledge');
  });
});

describe('Knowledge settings — explanations', () => {
  it('explains each row, the Documents row included', async () => {
    install({ enabled: true, agentWrites: 'review' });
    await render(() => undefined);

    for (const label of ['Agent knowledge', 'Agent writes']) {
      expect(
        container.querySelector(`button[aria-label="About ${label}"]`),
        label,
      ).not.toBeNull();
    }
    expect(
      container.querySelector('button[aria-label="About Documents"]'),
    ).toBeNull();
  });
});
