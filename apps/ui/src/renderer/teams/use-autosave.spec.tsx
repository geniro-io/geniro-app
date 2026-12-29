// @vitest-environment jsdom
import { act, useLayoutEffect, useRef } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createLiveValue, useLiveValue } from '../components/live-value';
import {
  AUTOSAVE_DELAY_MS,
  useAutosave,
  type UseAutosaveOptions,
  type UseAutosaveResult,
} from './use-autosave';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let latest: UseAutosaveResult;

type HarnessProps = UseAutosaveOptions & { savedSnapshot: string | null };

/** The owner's side: it records what is on disk whenever that changes. */
function Harness({ savedSnapshot, ...props }: HarnessProps): React.JSX.Element {
  latest = useAutosave(props);
  const state = useLiveValue(latest.status);
  const marked = useRef<string | null | undefined>(undefined);
  useLayoutEffect(() => {
    if (marked.current !== savedSnapshot) {
      marked.current = savedSnapshot;
      latest.markSaved(savedSnapshot);
    }
  });
  return <span data-testid="state">{state}</span>;
}

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.useFakeTimers();
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.useRealTimers();
});

/** Mount/update the hook with one set of options. Defaults describe an open
 *  team with one unsaved edit — `savedSnapshot: null` must survive as null
 *  (a `??` default would swallow it and silently pass the "no baseline" test). */
function render(
  props: Partial<HarnessProps> & { save: () => Promise<boolean> },
): void {
  const options: HarnessProps = {
    enabled: true,
    snapshot: 'v2',
    savedSnapshot: 'v1',
    ...props,
  };
  act(() => {
    root.render(<Harness {...options} />);
  });
}

/** Let the debounce fire and the write's promise settle. */
async function tick(ms = AUTOSAVE_DELAY_MS): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

function state(): string {
  return container.querySelector('[data-testid="state"]')!.textContent;
}

describe('useAutosave', () => {
  it('writes once the debounce elapses — and not before', async () => {
    const save = vi.fn().mockResolvedValue(true);
    render({ save });

    expect(state()).toBe('idle');
    await tick(AUTOSAVE_DELAY_MS - 1);
    expect(save).not.toHaveBeenCalled();

    await tick(1);
    expect(save).toHaveBeenCalledTimes(1);
    expect(state()).toBe('saved');
  });

  it('never writes a team that matches what was last saved', async () => {
    const save = vi.fn().mockResolvedValue(true);
    render({ save, snapshot: 'same', savedSnapshot: 'same' });
    await tick();
    expect(save).not.toHaveBeenCalled();
    expect(state()).toBe('idle');
  });

  it('stays silent before a team is open (no baseline snapshot)', async () => {
    const save = vi.fn().mockResolvedValue(true);
    render({ save, savedSnapshot: null });
    await tick();
    expect(save).not.toHaveBeenCalled();
  });

  it('writes nothing while disabled — a delete must not be undone by a queued save', async () => {
    const save = vi.fn().mockResolvedValue(true);
    render({ save, enabled: false });
    await tick();
    expect(save).not.toHaveBeenCalled();
  });

  it('restarts the debounce on each edit, so typing is ONE write', async () => {
    const save = vi.fn().mockResolvedValue(true);
    render({ save, snapshot: 'k1' });
    await tick(AUTOSAVE_DELAY_MS - 50);
    render({ save, snapshot: 'k2' });
    await tick(AUTOSAVE_DELAY_MS - 50);
    render({ save, snapshot: 'k3' });
    // Two near-misses so far: neither keystroke got to write.
    expect(save).not.toHaveBeenCalled();

    await tick();
    expect(save).toHaveBeenCalledTimes(1);
  });

  it('re-arms for edits that landed DURING a write', async () => {
    const save = vi.fn().mockResolvedValue(true);
    render({ save, snapshot: 'v2', savedSnapshot: 'v1' });
    await tick();
    expect(save).toHaveBeenCalledTimes(1);

    // The write persisted v2, but the user has since typed v3.
    render({ save, snapshot: 'v3', savedSnapshot: 'v2' });
    await tick();
    expect(save).toHaveBeenCalledTimes(2);
  });

  it('reports a rejected write as failed rather than claiming Saved', async () => {
    // The defensive catch: `persist` swallows its own errors, but nothing in
    // the type system stops a future save impl from rejecting.
    const save = vi.fn().mockRejectedValue(new Error('daemon down'));
    render({ save });
    await tick();
    expect(state()).toBe('failed');
  });

  it('clears a failed write once the document on disk is recorded', async () => {
    const save = vi.fn().mockResolvedValue(false);
    render({ save });
    await tick();
    expect(state()).toBe('failed');

    render({ save, snapshot: 'v3', savedSnapshot: 'v3' });
    expect(state()).toBe('idle');
  });

  it('writes a failed edit again once a record leaves it unsaved', async () => {
    const save = vi.fn().mockResolvedValueOnce(false).mockResolvedValue(true);
    render({ save });
    await tick();
    expect(state()).toBe('failed');

    render({ save, snapshot: 'v2', savedSnapshot: 'v0' });
    expect(state()).toBe('failed');
    await tick();
    expect(save).toHaveBeenCalledTimes(2);
    expect(state()).toBe('saved');
  });

  it('clears a failed write once the edit it carried is undone', async () => {
    const save = vi.fn().mockResolvedValue(false);
    render({ save });
    await tick();
    expect(state()).toBe('failed');

    render({ save, snapshot: 'v1' });
    expect(state()).toBe('idle');
    let flushed: boolean | undefined;
    await act(async () => {
      flushed = await latest.flush();
    });
    expect(flushed).toBe(true);
    expect(save).toHaveBeenCalledTimes(1);
    expect(state()).toBe('idle');
  });

  it('keeps the outcome of a write in flight when a document is recorded during it', async () => {
    let release: (ok: boolean) => void = () => {};
    const save = vi.fn(
      () =>
        new Promise<boolean>((resolve) => {
          release = resolve;
        }),
    );
    render({ save });
    await tick();
    expect(state()).toBe('saving');

    render({ save, snapshot: 'v2', savedSnapshot: 'v1b' });
    expect(state()).toBe('saving');

    await act(async () => {
      release(false);
    });
    expect(state()).toBe('failed');
  });

  it('flush writes immediately, without waiting out the debounce', async () => {
    const save = vi.fn().mockResolvedValue(true);
    render({ save });
    await act(async () => {
      await latest.flush();
    });
    expect(save).toHaveBeenCalledTimes(1);
  });

  it('never runs two writes at once (flush during an in-flight write)', async () => {
    let release: (ok: boolean) => void = () => {};
    const save = vi.fn(
      () =>
        new Promise<boolean>((resolve) => {
          release = resolve;
        }),
    );
    render({ save });

    // Debounced write starts and hangs.
    await tick();
    expect(save).toHaveBeenCalledTimes(1);
    expect(state()).toBe('saving');

    // Leaving the builder mid-write must not fire a second overlapping write.
    await act(async () => {
      void latest.flush();
    });
    expect(save).toHaveBeenCalledTimes(1);

    await act(async () => {
      release(true);
    });
    expect(state()).toBe('saved');
  });

  /**
   * Leaving the builder is `flush` then clear — so a flush that returned while
   * a write was still out, or reported nothing about how it went, let a leave
   * throw away edits no write had carried.
   */
  describe('flush answers whether the team is on disk', () => {
    it('waits out a write already in flight, then writes the edits made during it', async () => {
      const releases: ((ok: boolean) => void)[] = [];
      const save = vi.fn(
        () =>
          new Promise<boolean>((resolve) => {
            releases.push(resolve);
          }),
      );
      render({ save, snapshot: 'v2', savedSnapshot: 'v1' });
      await tick();
      expect(save).toHaveBeenCalledTimes(1);

      // The user types on while v2 is still being written, then leaves.
      render({ save, snapshot: 'v3', savedSnapshot: 'v1' });
      let flushed: boolean | undefined;
      await act(async () => {
        void latest.flush().then((ok) => {
          flushed = ok;
        });
      });
      expect(flushed).toBeUndefined();

      await act(async () => {
        releases[0]!(true);
      });
      // v2 landed, and v3 is not on disk: a second write carries it.
      expect(save).toHaveBeenCalledTimes(2);
      expect(flushed).toBeUndefined();

      await act(async () => {
        releases[1]!(true);
      });
      expect(flushed).toBe(true);
    });

    it('does not write twice when the write in flight already carried the team', async () => {
      let release: (ok: boolean) => void = () => {};
      const save = vi.fn(
        () =>
          new Promise<boolean>((resolve) => {
            release = resolve;
          }),
      );
      render({ save, snapshot: 'v2', savedSnapshot: 'v1' });
      await tick();

      let flushed: boolean | undefined;
      await act(async () => {
        void latest.flush().then((ok) => {
          flushed = ok;
        });
      });
      await act(async () => {
        release(true);
      });

      expect(save).toHaveBeenCalledTimes(1);
      expect(flushed).toBe(true);
    });

    it('writes again what was typed while its own write was out', async () => {
      const release: ((ok: boolean) => void)[] = [];
      const save = vi.fn(
        () =>
          new Promise<boolean>((resolve) => {
            release.push(resolve);
          }),
      );
      render({ save });
      let flushed: boolean | undefined;
      await act(async () => {
        void latest.flush().then((ok) => {
          flushed = ok;
        });
      });
      render({ save, snapshot: 'v3' });
      await act(async () => {
        release[0]!(true);
      });
      expect(flushed).toBeUndefined();
      await act(async () => {
        release[1]!(true);
      });

      expect(save).toHaveBeenCalledTimes(2);
      expect(flushed).toBe(true);
    });

    it('tries a failed write again once the daemon is reached anew', async () => {
      let reconnect: () => void = () => undefined;
      const client = {
        onReconnect: (listener: () => void) => {
          reconnect = listener;
          return () => undefined;
        },
      };
      const save = vi.fn().mockResolvedValueOnce(false).mockResolvedValue(true);
      render({ save, client });
      await tick();
      expect(state()).toBe('failed');

      act(() => reconnect());
      await tick();

      expect(save).toHaveBeenCalledTimes(2);
      expect(state()).toBe('saved');
    });

    it('tries a failed write again under the client of a restarted daemon', async () => {
      const client = () => ({ onReconnect: () => () => undefined });
      const save = vi.fn().mockResolvedValueOnce(false).mockResolvedValue(true);
      render({ save, client: client() });
      await tick();
      expect(state()).toBe('failed');

      render({ save, client: client() });
      await tick();

      expect(save).toHaveBeenCalledTimes(2);
      expect(state()).toBe('saved');
    });

    it('tries again a write that fails only after the daemon was reached anew', async () => {
      let reconnect: () => void = () => undefined;
      const client = {
        onReconnect: (listener: () => void) => {
          reconnect = listener;
          return () => undefined;
        },
      };
      let fail: () => void = () => undefined;
      const save = vi
        .fn()
        .mockReturnValueOnce(
          new Promise<boolean>((resolve) => {
            fail = () => resolve(false);
          }),
        )
        .mockResolvedValue(true);
      render({ save, client });
      await tick();
      expect(state()).toBe('saving');

      act(() => reconnect());
      await act(async () => fail());
      await tick();

      expect(save).toHaveBeenCalledTimes(2);
      expect(state()).toBe('saved');
    });

    it('reports a failed write as not saved', async () => {
      const save = vi.fn().mockResolvedValue(false);
      render({ save });
      let flushed: boolean | undefined;
      await act(async () => {
        flushed = await latest.flush();
      });
      expect(flushed).toBe(false);
    });

    it('reports a paused, dirty team as not saved — and writes nothing', async () => {
      const save = vi.fn().mockResolvedValue(true);
      render({ save, enabled: false });
      let flushed: boolean | undefined;
      await act(async () => {
        flushed = await latest.flush();
      });
      expect(flushed).toBe(false);
      expect(save).not.toHaveBeenCalled();
    });

    it('answers true for a clean team', async () => {
      const save = vi.fn().mockResolvedValue(true);
      render({ save, snapshot: 'same', savedSnapshot: 'same' });
      let flushed: boolean | undefined;
      await act(async () => {
        flushed = await latest.flush();
      });
      expect(flushed).toBe(true);
    });
  });

  describe('an owner whose edits reach its store before they are drawn', () => {
    it('writes them once paused, and a write redraws only what reads the status', async () => {
      const doc = createLiveValue('v1');
      const save = vi.fn().mockResolvedValue(true);
      let ownerRenders = 0;
      let owner!: UseAutosaveResult;
      function Status(): React.JSX.Element {
        return <span data-testid="state">{useLiveValue(owner.status)}</span>;
      }
      function Owner(): React.JSX.Element {
        ownerRenders += 1;
        owner = useAutosave({
          enabled: true,
          snapshot: 'v1',
          current: doc.get,
          changes: doc.subscribe,
          save: async () => {
            const ok = (await save(doc.get())) as boolean;
            if (ok) {
              owner.markSaved(doc.get());
            }
            return ok;
          },
        });
        useLayoutEffect(() => {
          owner.markSaved('v1');
        }, []);
        return <Status />;
      }
      act(() => {
        root.render(<Owner />);
      });
      const before = ownerRenders;

      act(() => {
        doc.set('v2');
      });
      await tick();

      expect(save).toHaveBeenCalledTimes(1);
      expect(save).toHaveBeenCalledWith('v2');
      expect(state()).toBe('saved');
      expect(ownerRenders).toBe(before);

      await tick();
      expect(save).toHaveBeenCalledTimes(1);
    });
  });
});
