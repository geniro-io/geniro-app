// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { AccessKeysState } from '../../shared/access-keys';
import {
  DIALOG_EXITS,
  lastInputWasPointer,
  leaveAsked,
  pressButton,
  typeInto,
} from '../__tests__/dialog-exits';
import { AccessKeys } from './access-keys';

const STATE: AccessKeysState = {
  keys: [
    {
      id: 'k-1',
      name: 'CI',
      right: 'run',
      createdAt: '2026-12-29T00:00:00.000Z',
      lastUsedAt: null,
    },
  ],
  url: 'http://127.0.0.1:5000',
  problem: null,
  commandFolder: null,
};

let root: Root;
let host: HTMLElement;
const getAccessKeys = vi.fn();
const createAccessKey = vi.fn();
const revokeAccessKey = vi.fn();

beforeEach(() => {
  getAccessKeys.mockResolvedValue(STATE);
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  Object.assign(window, {
    geniro: { getAccessKeys, createAccessKey, revokeAccessKey },
  });
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.resetAllMocks();
});

const show = (guest = false) =>
  act(async () => root.render(<AccessKeys guest={guest} />));
const button = (name: string) =>
  [...document.querySelectorAll('button')].findLast(
    (candidate) =>
      candidate.textContent?.trim() === name ||
      candidate.getAttribute('aria-label') === name,
  );
const press = (name: string) => act(async () => button(name)?.click());

describe('Settings → Access keys', () => {
  it('makes a key that only reads unless told otherwise, and shows it once', async () => {
    getAccessKeys.mockResolvedValue({ ...STATE, keys: [], url: null });
    createAccessKey.mockResolvedValue({ secret: 'geniro_once', state: STATE });
    await show();
    await press('New key');
    const name = document.querySelector<HTMLInputElement>('#access-key-name')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        'value',
      )!.set!.call(name, ' CI ');
      name.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await press('Create key');

    expect(createAccessKey).toHaveBeenCalledWith('CI', 'read');
    expect(document.body.textContent).toContain('geniro_once');
    await press('Done');
    expect(document.body.textContent).not.toContain('geniro_once');
    expect(host.textContent).toContain('http://127.0.0.1:5000');
  });

  it('asks before a typed name is dropped, never once the key is made', async () => {
    createAccessKey.mockResolvedValue({ secret: 'geniro_once', state: STATE });
    lastInputWasPointer();
    await show();
    await press('New key');
    typeInto('#access-key-name', 'CI');
    DIALOG_EXITS[0]!.leave();
    expect(leaveAsked()).toBe(true);
    pressButton('Keep editing');
    await press('Create key');
    DIALOG_EXITS[0]!.leave();
    expect(leaveAsked()).toBe(false);
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });

  it('says that a key to run chats runs commands here', async () => {
    await show();
    await press('New key');
    expect(document.body.textContent).not.toContain('run commands on this Mac');
    await press('Run chats');
    expect(document.body.textContent).toContain('run commands on this Mac');
  });

  it('revokes a key after a question, from a paired phone too, which makes none', async () => {
    revokeAccessKey.mockResolvedValue({ ...STATE, keys: [], url: null });
    await show(true);
    expect(host.textContent).toContain(
      'New keys are made in Geniro on your Mac.',
    );
    expect(
      [...host.querySelectorAll('button')].some(
        (each) => each.textContent === 'New key',
      ),
    ).toBe(false);
    await press('Revoke CI');
    expect(revokeAccessKey).not.toHaveBeenCalled();
    await press('Revoke');
    expect(revokeAccessKey).toHaveBeenCalledWith('k-1');
    expect(host.textContent).toContain('No access keys yet');
  });

  it('says why programs cannot reach it, and never reads as empty when it was not read', async () => {
    getAccessKeys.mockResolvedValueOnce({
      ...STATE,
      url: null,
      problem: 'Another program took port 5000.',
    });
    await show();
    expect(host.textContent).toContain('Another program took port 5000.');

    act(() => root.unmount());
    root = createRoot(host);
    getAccessKeys.mockRejectedValueOnce(new Error('It is starting.'));
    await show();
    expect(host.textContent).not.toContain('No access keys yet');
    expect(button('Retry')).toBeDefined();
  });
});
