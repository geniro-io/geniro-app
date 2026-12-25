import { afterEach, describe, expect, it, vi } from 'vitest';

import { IPC } from '../shared/contracts';
import type { FlushableWindow } from './line-measurement-flush';
import {
  discardEditsQuestion,
  editsSettled,
  SAVE_EDITS_TIMEOUT_MS,
  unsavedEdits,
} from './unsaved-edits';

afterEach(() => {
  vi.useRealTimers();
});

/** A window that answers each ask with what it could not save; null never answers. */
function windowHolding(unsaved: string[] | null): FlushableWindow {
  return {
    isDestroyed: () => false,
    webContents: {
      id: 4,
      send: (channel, requestId) => {
        if (channel === IPC.onSaveEdits && unsaved !== null) {
          queueMicrotask(() =>
            unsavedEdits.acknowledge(4, String(requestId), unsaved),
          );
        }
      },
    },
  };
}

describe('editsSettled', () => {
  it('lets the window go unasked once every edit is on disk', async () => {
    const confirm = vi.fn();

    expect(await editsSettled(windowHolding([]), confirm, vi.fn())).toBe(true);
    expect(await editsSettled(null, confirm, vi.fn())).toBe(true);
    expect(confirm).not.toHaveBeenCalled();
  });

  it('goes by the user’s answer over edits that could not be saved', async () => {
    const held = windowHolding(['the team “Dev Team”']);
    const confirm = vi.fn(async () => false);

    expect(await editsSettled(held, confirm, vi.fn())).toBe(false);
    expect(confirm).toHaveBeenCalledWith(['the team “Dev Team”']);
    expect(await editsSettled(held, async () => true, vi.fn())).toBe(true);
  });

  it('never lets a window that does not answer hold the quit', async () => {
    vi.useFakeTimers();
    const report = vi.fn();
    const settled = editsSettled(windowHolding(null), vi.fn(), report);

    await vi.advanceTimersByTimeAsync(SAVE_EDITS_TIMEOUT_MS);

    expect(await settled).toBe(true);
    expect(report).toHaveBeenCalledTimes(1);
  });
});

describe('discardEditsQuestion', () => {
  it('names what is lost, and stays by default', () => {
    const question = discardEditsQuestion('quit', ['the team “Dev Team”']);

    expect(question.detail).toContain('the team “Dev Team”');
    expect(question.buttons?.[question.defaultId!]).toBe('Keep Editing');
    expect(question.buttons?.[question.cancelId!]).toBe('Keep Editing');
  });
});
