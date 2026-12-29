// @vitest-environment jsdom
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { mountRoots } from '../__tests__/mount-into-document';
import { Dialog } from '../components/ui/dialog';
import { pushEscapeLayer } from '../components/ui/escape-layers';
import { MessageComposer } from './message-composer';

const openRoot = mountRoots();
const take = vi.fn();
const dismiss = vi.fn();
const screenKey = vi.fn();

function field(touch = false): HTMLTextAreaElement {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: touch && query.includes('coarse'),
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
  const { root, container } = openRoot();
  act(() => {
    root.render(
      <MessageComposer
        attachments={[]}
        onRemoveAttachment={() => undefined}
        onAttachFiles={() => undefined}
        onPasteImages={() => false}
        suggestion={{ text: 'Run the tests', take, dismiss, onShown: null }}
        textareaProps={{
          'aria-label': 'Message',
          placeholder: 'Message the agent…',
          onKeyDown: screenKey,
        }}
        actions={null}>
        {null}
      </MessageComposer>,
    );
  });
  return container.querySelector('textarea')!;
}

function press(
  target: HTMLElement,
  key: string,
  extra: KeyboardEventInit = {},
): KeyboardEvent {
  const event = new KeyboardEvent('keydown', {
    key,
    code: key,
    bubbles: true,
    cancelable: true,
    ...extra,
  });
  act(() => {
    target.dispatchEvent(event);
  });
  return event;
}

afterEach(() => {
  // Lets go of a key the last test held.
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Shift' }));
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe('a suggested reply in the message field', () => {
  it.each(['Tab', 'ArrowRight'])('is taken by %s', (key) => {
    expect(press(field(), key).defaultPrevented).toBe(true);
    expect(take).toHaveBeenCalledTimes(1);
    expect(screenKey).not.toHaveBeenCalled();
  });

  it.each([
    ['Shift+Tab', 'Tab', { shiftKey: true }],
    ['⌃Tab', 'Tab', { ctrlKey: true }],
    ['a Tab held on from another field', 'Tab', { repeat: true }],
    ['a Tab of an input method', 'Tab', { isComposing: true }],
    ['⌘→', 'ArrowRight', { metaKey: true }],
  ])('leaves %s to the window', (_name, key, extra) => {
    expect(press(field(), key, extra).defaultPrevented).toBe(false);
    expect(take).not.toHaveBeenCalled();
  });

  it('gives Enter nothing to send, held or not', () => {
    const input = field();
    press(input, 'Enter');
    press(input, 'Enter', { repeat: true });
    expect(screenKey).not.toHaveBeenCalled();
    expect(take).not.toHaveBeenCalled();
  });

  it('hides on Escape, whose repeats never reach the screen that would stop the agent', () => {
    const input = field();
    press(input, 'Escape');
    press(input, 'Escape', { repeat: true });
    expect(dismiss).toHaveBeenCalledTimes(1);
    expect(screenKey).not.toHaveBeenCalled();
  });

  it('leaves Escape to an open menu over the field', () => {
    const input = field();
    const close = pushEscapeLayer({ close: () => undefined });
    press(input, 'Escape');
    close();
    expect(dismiss).not.toHaveBeenCalled();
  });

  it('takes Escape first from a dialog that holds it, and leaves the next one to the dialog', () => {
    const onClose = vi.fn();
    const inDialog = (shown: boolean): React.JSX.Element => (
      <Dialog open onClose={onClose} label="Inbox" fullScreen bare>
        <MessageComposer
          attachments={[]}
          onRemoveAttachment={() => undefined}
          onAttachFiles={() => undefined}
          onPasteImages={() => false}
          suggestion={
            shown
              ? { text: 'Run the tests', take, dismiss, onShown: null }
              : null
          }
          textareaProps={{ 'aria-label': 'Message' }}
          actions={null}>
          {null}
        </MessageComposer>
      </Dialog>
    );
    const { root } = openRoot();
    act(() => root.render(inDialog(true)));
    const input = document.querySelector('textarea')!;

    press(input, 'Escape');
    press(input, 'Escape', { repeat: true });
    expect(dismiss).toHaveBeenCalledTimes(1);
    expect(onClose).not.toHaveBeenCalled();

    act(() => root.render(inDialog(false)));
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Shift' }));
    press(input, 'Escape');
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('leaves Escape to a dialog opened over the one that holds it', () => {
    const closeOver = vi.fn();
    const { root } = openRoot();
    act(() =>
      root.render(
        <>
          <Dialog open onClose={screenKey} label="Inbox" fullScreen bare>
            <MessageComposer
              attachments={[]}
              onRemoveAttachment={() => undefined}
              onAttachFiles={() => undefined}
              onPasteImages={() => false}
              suggestion={{
                text: 'Run the tests',
                take,
                dismiss,
                onShown: null,
              }}
              textareaProps={{ 'aria-label': 'Message' }}
              actions={null}>
              {null}
            </MessageComposer>
          </Dialog>
        </>,
      ),
    );
    const input = document.querySelector('textarea')!;
    act(() =>
      root.render(
        <>
          <Dialog open onClose={screenKey} label="Inbox" fullScreen bare>
            <MessageComposer
              attachments={[]}
              onRemoveAttachment={() => undefined}
              onAttachFiles={() => undefined}
              onPasteImages={() => false}
              suggestion={{
                text: 'Run the tests',
                take,
                dismiss,
                onShown: null,
              }}
              textareaProps={{ 'aria-label': 'Message' }}
              actions={null}>
              {null}
            </MessageComposer>
          </Dialog>
          <Dialog open onClose={closeOver} label="Archive?">
            Archive this thread?
          </Dialog>
        </>,
      ),
    );

    press(input, 'Escape');
    expect(dismiss).not.toHaveBeenCalled();
    expect(closeOver).toHaveBeenCalledTimes(1);
  });

  it('is taken by Use on a touch screen without raising the keyboard', () => {
    const input = field(true);
    const use = input.parentElement!.querySelector('button')!;
    expect(use.textContent).toBe('Use');
    act(() => use.click());
    expect(take).toHaveBeenCalledTimes(1);
    expect(document.activeElement).not.toBe(input);
  });

  it('is told to a screen reader with the way to take it', () => {
    const input = field();
    const said = document.getElementById(
      input.getAttribute('aria-describedby')!,
    );
    expect(said?.textContent).toContain('Run the tests');
    expect(said?.textContent).toContain('Tab');
  });
});
