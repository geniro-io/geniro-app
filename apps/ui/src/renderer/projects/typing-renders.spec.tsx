// @vitest-environment jsdom
import { act } from 'react';
import type { Root } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';

import { aProject } from '../__fixtures__/projects';
import { mountRoots } from '../__tests__/mount-into-document';
import type * as instructionBlocksModule from '../components/instruction-blocks';
import { createLiveValue } from '../components/live-value';
import type { DaemonApis } from '../daemon-api';
import { ProjectInstructionsForm } from './project-instructions-form';
import { UNMEASURED_INSTRUCTION_SIZES } from './use-project-instruction-sizes';

const renders = vi.hoisted(() => ({ blockList: 0 }));

vi.mock('../components/instruction-blocks', async (importOriginal) => {
  const actual = await importOriginal<typeof instructionBlocksModule>();
  return {
    ...actual,
    InstructionBlockList: (
      props: Parameters<typeof actual.InstructionBlockList>[0],
    ) => {
      renders.blockList += 1;
      return actual.InstructionBlockList(props);
    },
  };
});

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;

const openRoot = mountRoots();

function mount(
  project: ReturnType<typeof aProject>,
  updateProject: ReturnType<typeof vi.fn>,
): void {
  root = openRoot().root;
  const api = { updateProject } as unknown as DaemonApis['projects'];
  act(() => {
    root!.render(
      <ProjectInstructionsForm
        project={project}
        api={api}
        sizes={createLiveValue(UNMEASURED_INSTRUCTION_SIZES)}
        onStatus={vi.fn()}
        onError={vi.fn()}
      />,
    );
  });
}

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

describe('project instructions — typing redraws the field, not the list', () => {
  it('leaves the block list alone while the description is typed, and saves the text', async () => {
    vi.useFakeTimers();
    try {
      const updateProject = vi
        .fn()
        .mockResolvedValue({ instructionsRevision: 2 });
      mount(
        aProject({ id: 'p1', description: 'Old', instructionsRevision: 1 }),
        updateProject,
      );
      const field = document.body.querySelector<HTMLTextAreaElement>(
        '#project-description',
      )!;
      const before = renders.blockList;

      for (const text of ['Olda', 'Oldab', 'Oldabc']) {
        typeText(field, text);
      }

      expect(renders.blockList).toBe(before);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(1000);
      });
      expect(updateProject).toHaveBeenCalledWith(
        expect.objectContaining({
          projectId: 'p1',
          updateProjectDto: expect.objectContaining({
            description: 'Oldabc',
          }),
        }),
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it('leaves the block list alone while a block text is typed, and saves the text', async () => {
    vi.useFakeTimers();
    try {
      const updateProject = vi
        .fn()
        .mockResolvedValue({ instructionsRevision: 2 });
      mount(
        aProject({
          id: 'p1',
          instructionBlocks: [{ id: 'b1', title: 'Style', text: 'Short' }],
          instructionsRevision: 1,
        }),
        updateProject,
      );
      act(() => {
        document.body
          .querySelector<HTMLButtonElement>(
            '[data-block-id="b1"] button[aria-expanded="false"]',
          )!
          .click();
      });
      const field =
        document.body.querySelector<HTMLTextAreaElement>('#block-b1-text')!;
      const before = renders.blockList;

      for (const text of ['Shorta', 'Shortab']) {
        typeText(field, text);
      }

      expect(field.value).toBe('Shortab');
      expect(renders.blockList).toBe(before);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(1000);
      });
      expect(updateProject).toHaveBeenCalledWith(
        expect.objectContaining({
          updateProjectDto: expect.objectContaining({
            instructionBlocks: [{ id: 'b1', title: 'Style', text: 'Shortab' }],
          }),
        }),
      );
    } finally {
      vi.useRealTimers();
    }
  });
});
