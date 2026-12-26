// @vitest-environment jsdom
import { act, useState } from 'react';
import { expect, it, vi } from 'vitest';

import { mountRoots } from '../__tests__/mount-into-document';
import {
  type McpProjectSwitches,
  useProjectMcpSwitches,
} from './use-project-mcp-switches';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const openRoot = mountRoots();

type Request = {
  projectId: string;
  mcpProjectDisabledRequestDto: { names: string[] };
};

/** A daemon that holds each project's list, whose writes wait for `answer`. */
function setUp() {
  const stored = new Map<string, string[]>([
    ['p-a', []],
    ['p-b', []],
  ]);
  const waiting: (() => void)[] = [];
  const listed = (): McpProjectSwitches[] =>
    [...stored].map(([id, disabled]) => ({ id, disabled }));
  let reads: Promise<void> = Promise.resolve();
  let show: (projects: McpProjectSwitches[]) => void = () => undefined;
  let switches: ReturnType<typeof useProjectMcpSwitches> | null = null;
  const api = {
    setProjectMcpRegistryDisabled: vi.fn(
      ({ projectId, mcpProjectDisabledRequestDto: { names } }: Request) =>
        new Promise<{ names: string[] }>((resolve) => {
          waiting.push(() => {
            stored.set(projectId, names);
            resolve({ names });
          });
        }),
    ),
  };
  function Probe(): null {
    const [projects, setProjects] = useState(listed);
    show = setProjects;
    switches = useProjectMcpSwitches({
      api,
      projects,
      refresh: async () => {
        await reads;
        setProjects(listed());
        return true;
      },
    });
    return null;
  }
  const { root } = openRoot();
  act(() => root.render(<Probe />));
  return {
    stored,
    /** How many writes wait for an answer. */
    writes: () => waiting.length,
    /** From here on a list read never answers. */
    holdReads: () => {
      reads = new Promise<void>(() => {});
    },
    set: (projectId: string, name: string, on: boolean) =>
      act(async () => switches?.set(projectId, name, on)),
    shown: (projectId: string) => switches?.disabledIn(projectId),
    /** A list read before the writes under way landed. */
    showStale: () =>
      act(async () => show(listed().map((item) => ({ ...item })))),
    answer: () =>
      act(async () => {
        waiting.shift()?.();
        await Promise.resolve();
      }),
  };
}

it('keeps quick presses in two projects apart, and every one of them', async () => {
  const daemon = setUp();
  await daemon.set('p-a', 'linear', false);
  await daemon.set('p-b', 'linear', false);
  await daemon.set('p-a', 'github', false);
  await daemon.set('p-a', 'linear', true);
  for (let i = 0; i < 4; i += 1) {
    await daemon.answer();
  }

  expect(daemon.stored).toEqual(
    new Map([
      ['p-a', ['github']],
      ['p-b', ['linear']],
    ]),
  );
  expect(daemon.shown('p-a')).toEqual(['github']);
  expect(daemon.shown('p-b')).toEqual(['linear']);
});

it('never lets a list read before a press undo it, nor the next press drop it', async () => {
  const daemon = setUp();
  await daemon.set('p-a', 'linear', false);
  await daemon.showStale();
  expect(daemon.shown('p-a')).toEqual(['linear']);

  await daemon.set('p-a', 'github', false);
  await daemon.answer();
  await daemon.answer();

  expect(daemon.stored.get('p-a')).toEqual(['linear', 'github']);
});

it('sends a press at once though the list is still being read after the one before', async () => {
  const daemon = setUp();
  daemon.holdReads();
  await daemon.set('p-a', 'linear', false);
  await daemon.answer();
  await daemon.set('p-a', 'github', false);

  expect(daemon.writes()).toBe(1);
  await daemon.answer();
  expect(daemon.stored.get('p-a')).toEqual(['linear', 'github']);
  expect(daemon.shown('p-a')).toEqual(['linear', 'github']);
});
