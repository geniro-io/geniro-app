// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { MachineView } from '../../shared/machines';
import { Machines } from './machines';

const BOX: MachineView = {
  id: 'm-1',
  kind: 'own-server',
  access: { by: 'user-ssh' },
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
const renameMachine = vi.fn(async () => undefined);

beforeEach(() => {
  list = [BOX];
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  Object.assign(window, {
    geniro: {
      listMachines: async () => list,
      onMachinesChanged: () => () => undefined,
      addMachine,
      renameMachine,
      getStatus: async () => ({ appVersion: '1.4.0' }),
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
const choose = async (label: string) => {
  await act(async () =>
    document
      .querySelector<HTMLElement>('[aria-label="Actions for Home server"]')
      ?.click(),
  );
  const item = [
    ...document.querySelectorAll<HTMLElement>(
      '[role^="menuitem"], [role="option"]',
    ),
  ].find((candidate) => candidate.textContent?.includes(label));
  await act(async () => item?.click());
};
const type = (id: string, text: string) =>
  act(async () => {
    const field = document.getElementById(id) as HTMLInputElement;
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      'value',
    )?.set?.call(field, text);
    field.dispatchEvent(new Event('input', { bubbles: true }));
  });

describe('Settings → Machines', () => {
  it('opens a machine, and says why one could not be opened', async () => {
    await show();
    openMachine.mockRejectedValueOnce(new Error('Nothing answers at me@box.'));
    await choose('Open window');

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
    await choose('Remove');

    expect(removeMachine).not.toHaveBeenCalled();
    expect(document.body.textContent).toContain(
      'The machine, its chats and the agents working there stay as they are.',
    );
    await press('Remove');
    expect(removeMachine).toHaveBeenCalledWith('m-1');
  });

  it('says since when a machine has not answered, and still tries to open it', async () => {
    list = [
      {
        ...BOX,
        status: 'no-answer',
        silentSince: new Date(2020, 0, 2, 14, 2).toISOString(),
      },
    ];
    await show();
    expect(host.textContent).toContain('No answer');
    expect(host.textContent).toContain('since Jan 2, 2020, 14:02');
    await choose('Open window');
    expect(openMachine).toHaveBeenCalledWith('m-1');
  });

  it('adds the server whose line was pasted', async () => {
    addMachine.mockResolvedValueOnce({ ok: true, machine: BOX });
    await show();
    await press('Add machine');
    expect(document.body.textContent).toContain('install.sh');
    await type('machine-line', ' geniro://me@box:22/abc ');
    await press('Add');
    expect(addMachine).toHaveBeenCalledWith({
      line: 'geniro://me@box:22/abc',
      address: null,
    });
    expect(document.getElementById('machine-line')).toBeNull();
  });

  it('asks how this Mac reaches a server whose own address leads nowhere, and keeps the line', async () => {
    addMachine
      .mockResolvedValueOnce({
        ok: false,
        problem: 'Nothing answers at 10.0.0.4.',
        fix: null,
        needsAddress: true,
      })
      .mockResolvedValueOnce({ ok: true, machine: BOX });
    await show();
    await press('Add machine');
    await type('machine-line', 'geniro://me@10.0.0.4:22/abc');
    await press('Add');
    expect(document.body.textContent).toContain('Nothing answers at 10.0.0.4.');
    await type('machine-address', 'me@box');
    await press('Add');
    expect(addMachine).toHaveBeenLastCalledWith({
      line: 'geniro://me@10.0.0.4:22/abc',
      address: 'me@box',
    });
  });

  it('is read-only on a paired phone', async () => {
    await show(true);
    expect(host.textContent).toContain('Home server');
    expect(button('Add machine')).toBeUndefined();
    expect(
      document.querySelector('[aria-label="Actions for Home server"]'),
    ).toBeNull();
  });
});
