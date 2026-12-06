// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { memoryEntry } from '../__fixtures__/memories';
import type * as selectModule from '../components/ui/select';
import { MemoryCheckPanel } from './memory-check-panel';
import type { MemoryCheck } from './use-memory-check';

const renders = vi.hoisted(() => ({ select: 0 }));

vi.mock('../components/ui/select', async (importOriginal) => {
  const actual = await importOriginal<typeof selectModule>();
  return {
    ...actual,
    Select: (props: Parameters<typeof actual.Select>[0]) => {
      renders.select += 1;
      return actual.Select(props);
    },
  };
});

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const FINDING = {
  id: 'f1',
  kind: 'contradicts',
  a: memoryEntry({
    id: 'p1',
    handle: 'm31',
    title: 'Restart colima when Docker hangs',
    body: 'If Docker stops answering, run colima restart.',
    type: 'reference',
    projectId: 'project-website',
  }),
  b: memoryEntry({
    id: 'p2',
    handle: 'm32',
    title: 'Never restart colima',
    body: 'Do not restart colima.',
  }),
  quoteA: 'run colima restart',
  quoteB: 'Do not restart colima',
  reason: 'One says to restart colima, the other forbids it.',
  agentKind: 'claude',
  model: 'haiku',
  checkedAt: '2026-11-11T09:00:00.000Z',
};

let root: Root | null = null;
let container: HTMLDivElement | null = null;

afterEach(() => {
  act(() => {
    root?.unmount();
  });
  container?.remove();
  root = null;
  container = null;
});

function typeText(
  field: HTMLInputElement | HTMLTextAreaElement,
  text: string,
): void {
  const prototype =
    field instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(prototype, 'value')!.set!;
  act(() => {
    setter.call(field, text);
    field.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

describe('memory check merge — typing redraws the field, not the form', () => {
  it('leaves the filing pickers alone while the merged title is typed, and saves it', () => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    const merge = vi.fn().mockResolvedValue(null);
    const check = {
      pairs: {
        pairs: [],
        inputTokens: 0,
        requests: 0,
        costUsd: null,
        checkAgents: [],
      },
      running: false,
      checked: 0,
      queued: 0,
      stopping: false,
      findings: [FINDING],
      stop: vi.fn(),
      merge,
    } as unknown as MemoryCheck;
    act(() => {
      root!.render(
        <MemoryCheckPanel
          check={check}
          remote={false}
          settings={null}
          projectName={() => null}
          teamName={() => null}
        />,
      );
    });
    const mergeButton = [...document.body.querySelectorAll('button')].find(
      (button) => button.textContent?.trim() === 'Merge…',
    )!;
    act(() => {
      mergeButton.click();
    });
    const field = document.body.querySelector<HTMLInputElement>(
      '[data-slot="memory-finding-merge"] input',
    )!;
    const before = renders.select;

    for (const text of ['R', 'Re', 'Res']) {
      typeText(field, text);
    }

    expect(field.value).toBe('Res');
    expect(renders.select).toBe(before);
    const save = [...document.body.querySelectorAll('button')].find(
      (button) => button.textContent?.trim() === 'Save merged entry',
    )!;
    act(() => {
      save.click();
    });
    expect(merge).toHaveBeenCalledWith(
      FINDING,
      expect.objectContaining({ title: 'Res' }),
    );
  });
});
