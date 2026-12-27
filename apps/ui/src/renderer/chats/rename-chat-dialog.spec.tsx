// @vitest-environment jsdom
import { act } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { mountIntoDocument } from '../__tests__/mount-into-document';
import { RenameChatDialog } from './rename-chat-dialog';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const render = mountIntoDocument();

function open(onRename: (runId: string, title: string) => Promise<void>): {
  field: HTMLInputElement;
  save: (name: string) => Promise<void>;
  onClose: ReturnType<typeof vi.fn>;
} {
  const onClose = vi.fn();
  render(
    <RenameChatDialog
      chat={{ runId: 'r1', label: 'Fix the login loop' }}
      onRename={onRename}
      onClose={onClose}
    />,
  );
  const field = document.querySelector<HTMLInputElement>(
    'input[aria-label="Chat name"]',
  )!;
  return {
    field,
    onClose,
    save: (name) =>
      act(async () => {
        Object.getOwnPropertyDescriptor(
          HTMLInputElement.prototype,
          'value',
        )!.set!.call(field, name);
        field.dispatchEvent(new Event('input', { bubbles: true }));
        document.querySelector('form')!.requestSubmit();
      }),
  };
}

describe('RenameChatDialog', () => {
  it('opens on the current name, saves the typed one and closes', async () => {
    const onRename = vi.fn(() => Promise.resolve());
    const { field, save, onClose } = open(onRename);

    expect(field.value).toBe('Fix the login loop');
    await save('  Login loop ');
    expect(onRename).toHaveBeenCalledWith('r1', 'Login loop');
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('keeps the typed name and says why when the rename fails', async () => {
    const { field, save, onClose } = open(() =>
      Promise.reject(new Error('the daemon is away')),
    );

    await save('Login loop');
    expect(onClose).not.toHaveBeenCalled();
    expect(field.value).toBe('Login loop');
    expect(document.body.textContent).toContain('the daemon is away');
  });

  it('sends nothing for an unchanged or empty name', async () => {
    const onRename = vi.fn(() => Promise.resolve());
    const { save, onClose } = open(onRename);

    await save('   ');
    expect(onRename).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
