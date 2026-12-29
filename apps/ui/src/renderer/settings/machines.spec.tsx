// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { MachineView } from '../../shared/machines';
import { Machines } from './machines';

const BOX: MachineView = {
  id: 'm-1',
  name: 'Home server',
  address: 'me@box',
  geniroId: 'g-1',
  status: 'ready',
  version: '1.0.0',
  problem: null,
  fix: null,
  silentSince: null,
};

let root: Root;
let host: HTMLElement;
let list: MachineView[];
const removeMachine = vi.fn(async () => undefined);
const openMachine = vi.fn(async () => undefined);
const addMachine = vi.fn();

beforeEach(() => {
  list = [BOX];
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  Object.assign(window, {
    geniro: {
      listMachines: async () => list,
      onMachinesChanged: () => () => undefined,
      addMachine,
      removeMachine,
      openMachine,
    },
  });
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.clearAllMocks();
});

const show = (remote = false) =>
  act(async () => root.render(<Machines remote={remote} />));
const button = (name: string) =>
  [...document.querySelectorAll('button')].find(
    (candidate) => candidate.textContent?.trim() === name,
  );
const press = (name: string) => act(async () => button(name)?.click());

describe('Settings → Machines', () => {
  it('opens a machine, and says why one could not be opened', async () => {
    await show();
    openMachine.mockRejectedValueOnce(new Error('Nothing answers at me@box.'));
    await press('Open');

    expect(openMachine).toHaveBeenCalledWith('m-1');
    expect(host.textContent).toContain('Nothing answers at me@box.');
  });

  it('shows the command that fixes a machine it cannot open', async () => {
    list = [
      {
        ...BOX,
        status: 'needs-update',
        problem: 'Geniro there is too old for this app.',
        fix: 'ssh -t me@box ./install.sh',
      },
    ];
    await show();
    expect(host.textContent).toContain('Needs update');
    expect(host.textContent).toContain('ssh -t me@box ./install.sh');
  });

  it('asks before it removes one, saying the machine and its chats stay', async () => {
    await show();
    await act(async () =>
      document
        .querySelector<HTMLElement>('[aria-label="Actions for Home server"]')
        ?.click(),
    );
    const remove = [
      ...document.querySelectorAll<HTMLElement>(
        '[role^="menuitem"], [role="option"]',
      ),
    ].find((item) => item.textContent?.includes('Remove'));
    await act(async () => remove?.click());

    expect(removeMachine).not.toHaveBeenCalled();
    expect(document.body.textContent).toContain(
      'The machine, its chats and the agents working there stay as they are.',
    );
    await press('Remove');
    expect(removeMachine).toHaveBeenCalledWith('m-1');
  });

  it('offers to try again a machine that does not answer, and says since when', async () => {
    list = [
      {
        ...BOX,
        status: 'no-answer',
        problem: 'Nothing answers at me@box.',
        silentSince: new Date(2020, 0, 2, 14, 2).toISOString(),
      },
    ];
    await show();
    expect(host.textContent).toContain('No answer');
    expect(host.textContent).toContain('since Jan 2, 2020, 14:02');
    expect(button('Open')).toBeUndefined();

    await press('Try again');
    expect(openMachine).toHaveBeenCalledWith('m-1');
  });

  it('is read-only on a paired phone', async () => {
    await show(true);
    expect(host.textContent).toContain('Home server');
    expect(button('Open')).toBeUndefined();
    expect(
      document.querySelector('[aria-label="Actions for Home server"]'),
    ).toBeNull();
  });
});
