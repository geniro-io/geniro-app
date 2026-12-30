// @vitest-environment jsdom
import { act } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { mountRoots } from '../__tests__/mount-into-document';
import {
  MachineFilesQuestionProvider,
  useMachineFilesQuestion,
} from './machine-files-question';

const openRoot = mountRoots();
const before = window.geniro;
const getMachineFiles = vi.fn();
const allowMachineFiles = vi.fn(async () => undefined);
const started = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  window.geniro = {
    getMachineFiles,
    allowMachineFiles,
  } as unknown as typeof window.geniro;
});
afterEach(() => {
  window.geniro = before;
});

function Start(): React.JSX.Element {
  const ask = useMachineFilesQuestion();
  return (
    <button
      type="button"
      onClick={() => void ask('/shelf/apps', 'Home server').then(started)}>
      Send
    </button>
  );
}

async function send(): Promise<void> {
  const { root, container } = openRoot();
  await act(async () =>
    root.render(
      <MachineFilesQuestionProvider>
        <Start />
      </MachineFilesQuestionProvider>,
    ),
  );
  await act(async () => container.querySelector('button')!.click());
}

const answer = (name: string): Promise<void> =>
  act(async () => {
    [...document.querySelectorAll('button')]
      .find((button) => button.textContent === name)!
      .click();
  });

const pressEscape = (): Promise<void> =>
  act(async () => {
    document.activeElement!.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
    );
  });

it('asks before the first chat of a project, and starts it whatever the answer', async () => {
  getMachineFiles.mockResolvedValue({
    project: '/shelf',
    files: ['.env'],
    allowed: null,
  });
  await send();
  expect(document.body.textContent).toContain(
    'Let settings files go to your servers?',
  );
  expect(document.body.textContent).toContain(
    'every other server you add, and for such files you make later',
  );
  expect(started).not.toHaveBeenCalled();

  allowMachineFiles.mockRejectedValueOnce(new Error('The disk is full'));
  await answer('Take them');
  expect(document.body.textContent).toContain('The disk is full');
  expect(started).not.toHaveBeenCalled();

  await answer('Leave them here');
  expect(allowMachineFiles).toHaveBeenLastCalledWith('/shelf', false);
  expect(started).toHaveBeenCalledExactlyOnceWith(true);
});

it.each([
  ['Escape', () => pressEscape()],
  ['Cancel', () => answer('Cancel')],
])('starts nothing and saves no answer on %s', async (_how, close) => {
  getMachineFiles.mockResolvedValue({
    project: '/shelf',
    files: ['.env'],
    allowed: null,
  });
  await send();
  expect(document.activeElement?.textContent).toBe('Cancel');
  await close();

  expect(allowMachineFiles).not.toHaveBeenCalled();
  expect(started).toHaveBeenCalledExactlyOnceWith(false);
  expect(document.body.textContent).not.toContain('Let settings files go');
});

it.each([
  ['the user answered before', { files: ['.env'], allowed: false }],
  ['there is nothing to take', { files: [], allowed: null }],
])('does not ask when %s', async (_why, found) => {
  getMachineFiles.mockResolvedValue({ project: '/shelf', ...found });
  await send();

  expect(started).toHaveBeenCalledOnce();
  expect(allowMachineFiles).not.toHaveBeenCalled();
});
